import express from 'express';
import cors from 'cors';
import sqlite3 from 'sqlite3';
import bcrypt from 'bcrypt';
import crypto from 'crypto';
import Anthropic from '@anthropic-ai/sdk';

const app = express();
const PORT = 3001;

// Middleware
app.use(cors());
app.use(express.json());

// Database
const db = new sqlite3.Database('./aichain.db');

// Anthropic API
const anthropic = new Anthropic({
    apiKey: process.env.ANTHROPIC_API_KEY || "AIzaSyD2u2XrEyBbc_wQvjS96EdlI3Orkfx8bO8"
});

// Initialize database tables
db.serialize(() => {
    db.run(`CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        username TEXT UNIQUE NOT NULL,
        email TEXT,
        password TEXT NOT NULL,
        wallet_address TEXT,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )`);

    db.run(`CREATE TABLE IF NOT EXISTS traits (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL,
        trait_name TEXT NOT NULL,
        trait_value INTEGER DEFAULT 0,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(user_id, trait_name),
        FOREIGN KEY (user_id) REFERENCES users(id)
    )`);

    db.run(`CREATE TABLE IF NOT EXISTS blockchain (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL,
        block_index INTEGER NOT NULL,
        timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
        data TEXT NOT NULL,
        previous_hash TEXT,
        hash TEXT NOT NULL,
        FOREIGN KEY (user_id) REFERENCES users(id)
    )`);

    db.run(`CREATE TABLE IF NOT EXISTS completed_tasks (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL,
        task_id INTEGER NOT NULL,
        completed_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        score INTEGER,
        UNIQUE(user_id, task_id),
        FOREIGN KEY (user_id) REFERENCES users(id)
    )`);
});

// ==================== BLOCKCHAIN FUNCTIONS ====================
function calculateHash(index, timestamp, data, previousHash) {
    return crypto
        .createHash('sha256')
        .update(index + timestamp + JSON.stringify(data) + previousHash)
        .digest('hex');
}

async function addBlock(userId, data) {
    return new Promise((resolve, reject) => {
        db.get(
            'SELECT * FROM blockchain WHERE user_id = ? ORDER BY block_index DESC LIMIT 1',
            [userId],
            (err, lastBlock) => {
                if (err) return reject(err);

                const index = lastBlock ? lastBlock.block_index + 1 : 1;
                const previousHash = lastBlock ? lastBlock.hash : '0';
                const timestamp = Date.now();
                const hash = calculateHash(index, timestamp, data, previousHash);

                db.run(
                    `INSERT INTO blockchain (user_id, block_index, timestamp, data, previous_hash, hash)
                     VALUES (?, ?, ?, ?, ?, ?)`,
                    [userId, index, timestamp, JSON.stringify(data), previousHash, hash],
                    function(err) {
                        if (err) return reject(err);
                        resolve({
                            index,
                            timestamp,
                            data,
                            previousHash,
                            hash
                        });
                    }
                );
            }
        );
    });
}

// ==================== AUTH ENDPOINTS ====================
app.post('/api/register', async (req, res) => {
    const { username, email, password } = req.body;

    try {
        const hashedPassword = await bcrypt.hash(password, 10);

        db.run(
            'INSERT INTO users (username, email, password) VALUES (?, ?, ?)',
            [username, email, hashedPassword],
            async function(err) {
                if (err) {
                    return res.json({ 
                        success: false, 
                        message: 'Username already exists' 
                    });
                }

                const userId = this.lastID;

                // Create genesis block
                await addBlock(userId, {
                    type: 'GENESIS',
                    message: 'AIChain initialized for ' + username
                });

                res.json({ 
                    success: true, 
                    message: 'Registration successful',
                    userId 
                });
            }
        );
    } catch (error) {
        console.error('Register error:', error);
        res.json({ success: false, message: 'Server error' });
    }
});

app.post('/api/login', async (req, res) => {
    const { username, password } = req.body;

    db.get(
        'SELECT * FROM users WHERE username = ?',
        [username],
        async (err, user) => {
            if (err || !user) {
                return res.json({ 
                    success: false, 
                    message: 'Invalid credentials' 
                });
            }

            const validPassword = await bcrypt.compare(password, user.password);

            if (!validPassword) {
                return res.json({ 
                    success: false, 
                    message: 'Invalid credentials' 
                });
            }

            res.json({
                success: true,
                user: {
                    id: user.id,
                    username: user.username,
                    email: user.email,
                    created_at: user.created_at
                }
            });
        }
    );
});

// ==================== USER DATA ENDPOINTS ====================
app.get('/api/user/:userId', (req, res) => {
    const { userId } = req.params;

    db.get('SELECT * FROM users WHERE id = ?', [userId], (err, user) => {
        if (err || !user) {
            return res.json({ success: false, message: 'User not found' });
        }

        db.all(
            'SELECT * FROM traits WHERE user_id = ? ORDER BY trait_value DESC',
            [userId],
            (err, traits) => {
                db.all(
                    'SELECT * FROM blockchain WHERE user_id = ? ORDER BY block_index ASC',
                    [userId],
                    (err, blocks) => {
                        db.all(
                            'SELECT task_id FROM completed_tasks WHERE user_id = ?',
                            [userId],
                            (err, completedTasks) => {
                                const blockchain = blocks.map(b => ({
                                    index: b.block_index,
                                    timestamp: b.timestamp,
                                    data: JSON.parse(b.data),
                                    previousHash: b.previous_hash,
                                    hash: b.hash
                                }));

                                res.json({
                                    success: true,
                                    user: {
                                        id: user.id,
                                        username: user.username,
                                        email: user.email,
                                        wallet_address: user.wallet_address
                                    },
                                    traits: traits || [],
                                    blockchain: blockchain || [],
                                    completed_tasks: completedTasks ? completedTasks.map(t => t.task_id) : []
                                });
                            }
                        );
                    }
                );
            }
        );
    });
});

app.post('/api/user/wallet', (req, res) => {
    const { user_id, wallet_address } = req.body;

    db.run(
        'UPDATE users SET wallet_address = ? WHERE id = ?',
        [wallet_address, user_id],
        (err) => {
            if (err) {
                return res.json({ success: false, message: 'Failed to update wallet' });
            }
            res.json({ success: true });
        }
    );
});

app.post('/api/user/update', async (req, res) => {
    const { user_id, email, password } = req.body;

    try {
        if (password) {
            const hashedPassword = await bcrypt.hash(password, 10);
            db.run(
                'UPDATE users SET email = ?, password = ? WHERE id = ?',
                [email, hashedPassword, user_id],
                (err) => {
                    if (err) {
                        return res.json({ success: false, message: 'Update failed' });
                    }
                    res.json({ success: true });
                }
            );
        } else {
            db.run(
                'UPDATE users SET email = ? WHERE id = ?',
                [email, user_id],
                (err) => {
                    if (err) {
                        return res.json({ success: false, message: 'Update failed' });
                    }
                    res.json({ success: true });
                }
            );
        }
    } catch (error) {
        console.error('Update error:', error);
        res.json({ success: false, message: 'Server error' });
    }
});

// ==================== TASK COMPLETION ENDPOINT ====================
app.post('/api/task/complete', async (req, res) => {
    const { user_id, task_id, task_name, rewards, score } = req.body;

    try {
        // Mark task as completed
        db.run(
            'INSERT OR REPLACE INTO completed_tasks (user_id, task_id, score) VALUES (?, ?, ?)',
            [user_id, task_id, score || 0]
        );

        // Update traits
        for (const [traitName, value] of Object.entries(rewards)) {
            await new Promise((resolve) => {
                db.get(
                    'SELECT trait_value FROM traits WHERE user_id = ? AND trait_name = ?',
                    [user_id, traitName],
                    (err, row) => {
                        const currentValue = row ? row.trait_value : 0;
                        const newValue = Math.min(100, currentValue + value);

                        db.run(
                            `INSERT INTO traits (user_id, trait_name, trait_value, updated_at)
                             VALUES (?, ?, ?, CURRENT_TIMESTAMP)
                             ON CONFLICT(user_id, trait_name)
                             DO UPDATE SET trait_value = ?, updated_at = CURRENT_TIMESTAMP`,
                            [user_id, traitName, newValue, newValue],
                            resolve
                        );
                    }
                );
            });
        }

        // Add to blockchain
        const block = await addBlock(user_id, {
            type: 'TASK_COMPLETED',
            task_id: task_id,
            task: task_name,
            rewards: rewards,
            score: score
        });

        res.json({ 
            success: true, 
            message: 'Task completed!',
            block: block
        });

    } catch (error) {
        console.error('Error completing task:', error);
        res.json({ success: false, message: 'Error saving task' });
    }
});

// ==================== QUESTION GENERATION ====================
app.post('/api/generate-questions', async (req, res) => {
    try {
        const { taskName, taskEmoji } = req.body;
        
        const message = await anthropic.messages.create({
            model: "claude-sonnet-4-20250514",
            max_tokens: 3000,
            messages: [{
                role: "user",
                content: `Create 5 story-based situational scenarios about "${taskName}" ${taskEmoji}. 

Make each scenario:
- A realistic 2-4 sentence story about everyday life
- Include clear character emotions and motivations  
- Present a moral dilemma or decision point
- Options showing different levels of demonstrating the trait

Return ONLY valid JSON array (no markdown, no extra text):

[
  {
    "question": "Detailed 2-4 sentence story scenario...",
    "options": [
      "Best response showing strong trait",
      "Good response showing moderate trait", 
      "Weak response showing minimal trait",
      "Poor response showing absence of trait"
    ],
    "correct": 0,
    "feedback": "Why option 1 best demonstrates ${taskName}"
  }
]

Generate exactly 5 unique scenarios for ${taskName}.`
            }]
        });

        const content = message.content[0].text;
        const jsonMatch = content.match(/\[[\s\S]*\]/);
        
        if (jsonMatch) {
            const questions = JSON.parse(jsonMatch[0]);
            res.json({ success: true, questions });
        } else {
            throw new Error('Invalid response format');
        }
        
    } catch (error) {
        console.error('Error generating questions:', error);
        res.json({ 
            success: false, 
            error: error.message,
            fallback: true 
        });
    }
});

// ==================== AI CHAT ENDPOINT ====================
const chatSessions = new Map();

app.post('/api/ai/chat', async (req, res) => {
    const { user_id, message } = req.body;
    
    console.log('💬 Chat request from user:', user_id, 'Message:', message);

    try {
        // Get user traits for personality
        db.all(
            'SELECT trait_name, trait_value FROM traits WHERE user_id = ?',
            [user_id],
            async (err, traits) => {
                if (err) {
                    console.error('Database error:', err);
                    return res.json({
                        success: false,
                        message: '🤖 Database error. Try again?'
                    });
                }

                const traitString = traits
                    .map(t => `${t.trait_name}: ${t.trait_value}%`)
                    .join(', ');

                // Simple fallback response (no Anthropic API call)
                const responses = [
                    `🧟 Hey there! I'm your AIChain companion. Complete tasks to give me personality traits! ${traitString ? `My current traits: ${traitString}` : ''}`,
                    `⛏️ Thanks for chatting! My personality develops as you complete tasks. ${traitString ? `Right now I have: ${traitString}` : 'I have no traits yet!'}`,
                    `🎮 Great to hear from you! Keep completing tasks to shape my personality. ${traitString || 'Start with any task to begin!'}`,
                    `💎 I love talking with you! Each task you complete adds to my character. ${traitString || 'Let\'s get started with a task!'}`,
                    `🌟 Awesome message! Complete more tasks to unlock my full personality. ${traitString || 'No traits yet - pick a task!'}`
                ];

                const aiReply = responses[Math.floor(Math.random() * responses.length)];

                // Add to blockchain
                await addBlock(user_id, {
                    type: 'MESSAGE',
                    message: message,
                    response: aiReply
                });

                console.log('✅ Chat response sent');

                res.json({
                    success: true,
                    message: aiReply,
                    final: true
                });
            }
        );

    } catch (error) {
        console.error('❌ Chat error:', error);
        res.json({
            success: false,
            message: '🤖 Sorry, I had a glitch! Try again?'
        });
    }
});

// ==================== TRANSFER ENDPOINT ====================
app.post('/api/transfer', async (req, res) => {
    console.log('📥 Transfer request received:', req.body);
    
    const { user_id, sender_wallet, recipient_wallet, reward_amount, currency, converted_amount } = req.body;

    try {
        // Validate inputs
        if (!user_id) {
            console.log('❌ Missing user_id');
            return res.json({ success: false, message: 'User ID is required' });
        }
        
        if (!sender_wallet || !recipient_wallet) {
            console.log('❌ Missing wallet addresses');
            return res.json({ success: false, message: 'Wallet addresses are required' });
        }

        if (!reward_amount || reward_amount <= 0) {
            console.log('❌ Invalid reward amount');
            return res.json({ success: false, message: 'Invalid reward amount' });
        }

        console.log('✅ Validation passed');

        // Get all blockchain entries
        const blocks = await new Promise((resolve, reject) => {
            db.all(
                'SELECT * FROM blockchain WHERE user_id = ? ORDER BY block_index ASC',
                [user_id],
                (err, rows) => {
                    if (err) {
                        console.error('❌ Database error:', err);
                        return reject(err);
                    }
                    resolve(rows || []);
                }
            );
        });

        console.log(`📦 Found ${blocks.length} blockchain entries`);

        // Calculate balance
        let userBalance = 0;
        
        blocks.forEach(block => {
            try {
                const data = JSON.parse(block.data);
                
                if (data.type === 'TASK_COMPLETED' && data.rewards) {
                    const taskRewards = Object.values(data.rewards).reduce((a, b) => a + b, 0);
                    userBalance += taskRewards;
                    console.log(`  + Task reward: ${taskRewards} (Total: ${userBalance})`);
                }
                
                if (data.type === 'TRANSFER') {
                    if (data.sender_wallet === sender_wallet) {
                        userBalance -= data.reward_amount;
                        console.log(`  - Transfer sent: ${data.reward_amount} (Total: ${userBalance})`);
                    }
                    if (data.recipient_wallet === sender_wallet) {
                        userBalance += data.reward_amount;
                        console.log(`  + Transfer received: ${data.reward_amount} (Total: ${userBalance})`);
                    }
                }
            } catch (parseError) {
                console.error('❌ Error parsing block:', parseError);
            }
        });

        console.log(`💰 Final balance: ${userBalance}`);
        console.log(`💸 Requested transfer: ${reward_amount}`);

        // Check sufficient balance
        if (userBalance < reward_amount) {
            console.log('❌ Insufficient balance');
            return res.json({ 
                success: false, 
                message: `Insufficient balance. You have ${userBalance} rewards, need ${reward_amount}` 
            });
        }

        // Verify sender wallet belongs to user
        const userCheck = await new Promise((resolve, reject) => {
            db.get(
                'SELECT wallet_address FROM users WHERE id = ?',
                [user_id],
                (err, row) => {
                    if (err) return reject(err);
                    resolve(row);
                }
            );
        });

        if (!userCheck || userCheck.wallet_address !== sender_wallet) {
            console.log('❌ Wallet mismatch');
            return res.json({ 
                success: false, 
                message: 'Sender wallet does not match your account' 
            });
        }

        console.log('✅ Wallet verified');

        // Create transfer block
        const transferData = {
            type: 'TRANSFER',
            sender_wallet: sender_wallet,
            recipient_wallet: recipient_wallet,
            reward_amount: parseFloat(reward_amount),
            currency: currency,
            converted_amount: converted_amount,
            timestamp: Date.now()
        };

        console.log('📝 Creating blockchain entry...');

        const block = await addBlock(user_id, transferData);

        const newBalance = userBalance - reward_amount;

        console.log(`✅ Transfer successful! New balance: ${newBalance}`);

        res.json({ 
            success: true, 
            message: 'Transfer successful!',
            block: block,
            new_balance: newBalance,
            transferred_amount: reward_amount
        });

    } catch (error) {
        console.error('❌ Transfer error:', error);
        res.json({ 
            success: false, 
            message: 'Server error: ' + error.message 
        });
    }
});

// ==================== GET BALANCE ENDPOINT ====================
app.get('/api/balance/:userId', async (req, res) => {
    const { userId } = req.params;

    try {
        const user = await new Promise((resolve, reject) => {
            db.get(
                'SELECT wallet_address FROM users WHERE id = ?',
                [userId],
                (err, row) => {
                    if (err) return reject(err);
                    resolve(row);
                }
            );
        });

        if (!user || !user.wallet_address) {
            return res.json({
                success: true,
                balance: 0,
                wallet: null
            });
        }

        const wallet = user.wallet_address;

        const blocks = await new Promise((resolve, reject) => {
            db.all(
                'SELECT * FROM blockchain WHERE user_id = ? ORDER BY block_index ASC',
                [userId],
                (err, rows) => {
                    if (err) return reject(err);
                    resolve(rows || []);
                }
            );
        });

        let balance = 0;

        blocks.forEach(block => {
            try {
                const data = JSON.parse(block.data);
                
                if (data.type === 'TASK_COMPLETED' && data.rewards) {
                    const taskRewards = Object.values(data.rewards).reduce((a, b) => a + b, 0);
                    balance += taskRewards;
                }
                
                if (data.type === 'TRANSFER') {
                    if (data.sender_wallet === wallet) {
                        balance -= data.reward_amount;
                    }
                    if (data.recipient_wallet === wallet) {
                        balance += data.reward_amount;
                    }
                }
            } catch (parseError) {
                console.error('Error parsing block:', parseError);
            }
        });

        res.json({
            success: true,
            balance: balance,
            wallet: wallet
        });

    } catch (error) {
        console.error('Balance fetch error:', error);
        res.json({
            success: false,
            message: 'Error fetching balance',
            balance: 0
        });
    }
});

// Start server
app.listen(PORT, () => {
    console.log(`✅ Server running on http://localhost:${PORT}`);
    console.log(`📡 API endpoints available:`);
    console.log(`   - POST /api/register`);
    console.log(`   - POST /api/login`);
    console.log(`   - GET  /api/user/:userId`);
    console.log(`   - POST /api/user/wallet`);
    console.log(`   - POST /api/user/update`);
    console.log(`   - POST /api/task/complete`);
    console.log(`   - POST /api/generate-questions`);
    console.log(`   - POST /api/ai/chat`);
    console.log(`   - POST /api/transfer`);
    console.log(`   - GET  /api/balance/:userId`);
    console.log(`\n🎮 AIChain Backend Ready!`);
});