import mysql from "mysql2/promise";

export const db = await mysql.createPool({
  host: "localhost",
  user: "root",
  password: "1235",
  database: "aichain_db",
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0
});

// Test database connection
try {
  const connection = await db.getConnection();
  console.log("✅ Database connected successfully!");
  connection.release();
} catch (error) {
  console.error("❌ Database connection failed:", error.message);
  process.exit(1);
}