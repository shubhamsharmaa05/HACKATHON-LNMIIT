import google.generativeai as genai
from collections import defaultdict

# =========================
# CONFIG
# =========================
GEMINI_API_KEY = "AIzaSyD2u2XrEyBbc_wQvjS96EdlI3Orkfx8bO8"
TOTAL_QUESTIONS = 5
SMALL_TALK_TURNS = 2

# =========================
# GEMINI SETUP
# =========================
genai.configure(api_key=GEMINI_API_KEY)

model = genai.GenerativeModel(
    model_name="gemini-2.5-flash-lite"
)

def ask_gemini(prompt: str) -> str:
    response = model.generate_content(prompt)
    return response.text.strip()

# =========================
# TRAIT MAPPING (ALGORITHM)
# =========================
TRAIT_MAP = {
    "A": {"Analytical": 2, "Introvert": 1},
    "B": {"Creative": 2, "Risk-Taker": 1},
    "C": {"Leader": 2, "Extrovert": 1},
    "D": {"Team Player": 2, "Empathetic": 1}
}

trait_scores = defaultdict(int)

def update_traits(option: str):
    if option in TRAIT_MAP:
        for trait, weight in TRAIT_MAP[option].items():
            trait_scores[trait] += weight

# =========================
# PROMPTS
# =========================
SMALL_TALK_PROMPT = """
You are a friendly AI assistant having a casual conversation.
Ask short, natural questions to understand the user better.
Do not ask personality test questions yet.
Keep it light and friendly.
"""

TRANSITION_PROMPT = """
Based on the conversation so far, gently explain that
you'd like to ask a few short multiple-choice questions
to understand the user's personality better.
Be friendly and reassuring.
"""

SYSTEM_PROMPT = """
You are a personality assessment AI.

Rules:
- Ask ONE question at a time
- Always give exactly 4 options: A, B, C, D
- Options must reflect different personality tendencies
- Do NOT repeat questions
- Do NOT explain answers
- Be neutral and concise
"""

QUESTION_PROMPT = """
Ask a new personality assessment question.

Format strictly like this:

Question: <question text>

A) <option>
B) <option>
C) <option>
D) <option>
"""

def final_analysis_prompt(traits):
    trait_list = ", ".join(traits)
    return f"""
The user's dominant personality traits are:
{trait_list}

Explain these traits in simple, friendly language.
Do not mention scores, options, or algorithms.
Give practical insights about how this person thinks and behaves.
"""

# =========================
# MAIN AGENT LOOP
# =========================
def run_agent():
    print("\n🤖 Hey! Let's chat a bit 😊\n")

    conversation_history = ""

    # -------------------------
    # 1. NORMAL CONVERSATION
    # -------------------------
    for _ in range(SMALL_TALK_TURNS):
        ai_msg = ask_gemini(SMALL_TALK_PROMPT + conversation_history)
        print("AI:", ai_msg)

        user_msg = input("You: ")
        conversation_history += f"\nUser: {user_msg}\nAI: {ai_msg}\n"

    # -------------------------
    # 2. TRANSITION TO TEST
    # -------------------------
    transition = ask_gemini(TRANSITION_PROMPT + conversation_history)
    print("\nAI:", transition)

    input("\nPress Enter to continue...\n")

    # -------------------------
    # 3. PERSONALITY QUESTIONS
    # -------------------------
    print("🧠 Personality Assessment Begins")
    print("Answer by typing A, B, C, or D\n")

    asked_questions = set()

    for i in range(TOTAL_QUESTIONS):
        prompt = SYSTEM_PROMPT + QUESTION_PROMPT
        question = ask_gemini(prompt)

        while question in asked_questions:
            question = ask_gemini(prompt)

        asked_questions.add(question)

        print(f"\nQuestion {i + 1}:")
        print(question)

        while True:
            choice = input("\nYour choice (A/B/C/D): ").strip().upper()
            if choice in ["A", "B", "C", "D"]:
                break
            print("❌ Invalid input. Choose A, B, C, or D.")

        update_traits(choice)

    # -------------------------
    # 4. FINAL ANALYSIS
    # -------------------------
    sorted_traits = sorted(
        trait_scores.items(),
        key=lambda x: x[1],
        reverse=True
    )

    top_traits = [trait for trait, _ in sorted_traits[:5]]

    print("\n🔍 Analyzing your personality...\n")

    analysis = ask_gemini(final_analysis_prompt(top_traits))
    print("AI:", analysis)

# =========================
# ENTRY POINT
# =========================
if __name__ == "__main__":
    run_agent()
