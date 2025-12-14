from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
import json
from collections import defaultdict
import random

app = FastAPI()

# ---------------- CORS ----------------
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

# ---------------- LOAD QUESTIONS ----------------
with open("questions.json", "r", encoding="utf-8") as f:
    QUESTIONS = {q["id"]: q for q in json.load(f)}

# User data storage
user_traits = defaultdict(lambda: defaultdict(int))
user_current_question = {}
user_conversation_started = {}

# ---------------- MODELS ----------------
class ChatRequest(BaseModel):
    user_id: int
    message: str

# ---------------- HELPER FUNCTIONS ----------------
def get_question_by_id(question_id):
    """Get question from QUESTIONS dict"""
    return QUESTIONS.get(question_id)

def process_answer(user_id, answer_text, current_question):
    """Process user's answer and update traits"""
    answer_lower = answer_text.lower().strip()
    
    selected_option = None
    
    # Method 1: Check if user typed A, B, C, D
    if len(answer_lower) <= 3:
        for idx, option in enumerate(current_question["options"]):
            option_letter = chr(65 + idx).lower()
            if answer_lower in [option_letter, f"{option_letter})", f"{option_letter}."]:
                selected_option = option
                break
    
    # Method 2: Check if answer contains option text
    if not selected_option:
        for option in current_question["options"]:
            option_text_lower = option["text"].lower()
            if option_text_lower in answer_lower or answer_lower in option_text_lower:
                selected_option = option
                break
    
    # Method 3: Fuzzy matching
    if not selected_option:
        for option in current_question["options"]:
            option_words = set(option["text"].lower().split())
            answer_words = set(answer_lower.split())
            if len(option_words & answer_words) / max(len(option_words), 1) > 0.4:
                selected_option = option
                break
    
    # Update traits if option found
    if selected_option:
        for trait, value in selected_option["effects"].items():
            user_traits[user_id][trait] += value
        
        return selected_option.get("next"), selected_option
    
    # Default to first option
    default_option = current_question["options"][0]
    for trait, value in default_option["effects"].items():
        user_traits[user_id][trait] += value
    
    return default_option.get("next"), default_option

# ---------------- AI CHAT ENDPOINT ----------------
@app.post("/api/ai/chat")
def ai_chat(req: ChatRequest):
    uid = req.user_id
    message = req.message.strip()
    
    print(f"\n{'='*60}")
    print(f"📩 Received message from user {uid}: '{message}'")
    print(f"Conversation started: {user_conversation_started.get(uid, False)}")
    print(f"Current question: {user_current_question.get(uid)}")
    print(f"{'='*60}\n")
    
    # First interaction - start with K1
    if uid not in user_conversation_started:
        print(f"🆕 Starting new conversation for user {uid}")
        user_conversation_started[uid] = True
        first_question = get_question_by_id("K1")
        user_current_question[uid] = "K1"
        
        return {
            "type": "question",
            "question": first_question["question"],
            "options": [opt["text"] for opt in first_question["options"]],
            "traits": dict(user_traits[uid]),
            "acknowledgment": "Let's discover your personality! 🎯"
        }
    
    # Process answer to current question
    current_q_id = user_current_question.get(uid, "K1")
    current_question = get_question_by_id(current_q_id)
    
    if not current_question:
        print(f"⚠️ Question {current_q_id} not found, resetting to K1")
        current_q_id = "K1"
        user_current_question[uid] = current_q_id
        current_question = get_question_by_id(current_q_id)
    
    # Process the answer
    next_q_id, selected_option = process_answer(uid, message, current_question)
    
    print(f"✅ Processed answer:")
    print(f"   Selected: {selected_option['text']}")
    print(f"   Effects: {selected_option['effects']}")
    print(f"   Next: {next_q_id}")
    
    # If no next question (end of questionnaire)
    if not next_q_id:
        top_traits = sorted(
            user_traits[uid].items(), 
            key=lambda x: x[1], 
            reverse=True
        )[:5]
        
        trait_summary = ", ".join([f"{t}: {v}" for t, v in top_traits])
        
        print(f"🎉 Questionnaire completed for user {uid}")
        print(f"Final traits: {trait_summary}")
        
        return {
            "type": "complete",
            "message": f"🎉 Questionnaire complete! Your top traits: {trait_summary}",
            "traits": dict(user_traits[uid]),
            "final": True
        }
    
    # Get next question
    next_question = get_question_by_id(next_q_id)
    user_current_question[uid] = next_q_id
    
    # Acknowledgments
    acknowledgments = [
        "Interesting choice! 💭",
        "I see... 🤔",
        "That tells me a lot about you! ✨",
        "Got it! 👍",
        "Noted! 📝",
        "Fascinating! 🌟",
        "Understood! 🎯"
    ]
    
    response_text = random.choice(acknowledgments)
    
    print(f"📤 Sending next question: {next_q_id} - {next_question['question']}")
    
    return {
        "type": "question",
        "question": next_question["question"],
        "options": [opt["text"] for opt in next_question["options"]],
        "traits": dict(user_traits[uid]),
        "acknowledgment": response_text
    }

# ---------------- USER API ----------------
@app.get("/api/user/{user_id}")
def get_user(user_id: int):
    return {
        "id": user_id,
        "username": f"User{user_id}",
        "traits": dict(user_traits[user_id])
    }

# ---------------- RESET USER ----------------
@app.post("/api/user/{user_id}/reset")
def reset_user(user_id: int):
    """Reset user's progress"""
    if user_id in user_traits:
        del user_traits[user_id]
    if user_id in user_current_question:
        del user_current_question[user_id]
    if user_id in user_conversation_started:
        del user_conversation_started[user_id]
    
    print(f"🔄 Reset user {user_id}")
    
    return {"success": True, "message": "User progress reset"}

# ---------------- DEBUG ENDPOINT ----------------
@app.get("/api/debug/{user_id}")
def debug_user(user_id: int):
    """Debug endpoint to see user state"""
    return {
        "user_id": user_id,
        "current_question": user_current_question.get(user_id),
        "traits": dict(user_traits[user_id]),
        "conversation_started": user_conversation_started.get(user_id, False),
        "all_questions": list(QUESTIONS.keys())
    }

# ---------------- ROOT ENDPOINT ----------------
@app.get("/")
def root():
    return {
        "status": "AIChain Backend Running ✅",
        "total_questions": len(QUESTIONS),
        "question_ids": list(QUESTIONS.keys())
    }

if __name__ == "__main__":
    import uvicorn
    print("🚀 Starting AIChain Backend Server...")
    print("📍 Server will run on http://localhost:3001")
    uvicorn.run(app, host="0.0.0.0", port=3001)