import json
import faiss
import numpy as np
from sentence_transformers import SentenceTransformer

# ============================
# CONFIG
# ============================
JSON_FILE = "questions.json"
FAISS_INDEX_FILE = "faiss.index"
METADATA_FILE = "metadata.json"

# ============================
# LOAD JSON DATA
# ============================
with open(JSON_FILE, "r", encoding="utf-8") as f:
    data = json.load(f)

texts = []
metadata = []

for item in data:
    # Combine question + answer for better embeddings
    text = f"Question: {item['question']} Answer: {item['options']}"
    texts.append(text)
    metadata.append(item)

print(f"Loaded {len(texts)} records")

# ============================
# LOAD EMBEDDING MODEL (CPU)
# ============================
model = SentenceTransformer("all-MiniLM-L6-v2")

# ============================
# CREATE EMBEDDINGS
# ============================
embeddings = model.encode(
    texts,
    batch_size=32,
    show_progress_bar=True
)

embeddings = np.array(embeddings).astype("float32")

print("Embedding shape:", embeddings.shape)

# ============================
# CREATE FAISS INDEX (CPU)
# ============================
dimension = embeddings.shape[1]  # 384
index = faiss.IndexFlatL2(dimension)

index.add(embeddings)

print("Vectors stored in FAISS:", index.ntotal)

# ============================
# SAVE FAISS INDEX + METADATA
# ============================
faiss.write_index(index, FAISS_INDEX_FILE)

with open(METADATA_FILE, "w", encoding="utf-8") as f:
    json.dump(metadata, f, indent=2)

print("FAISS index and metadata saved successfully!")

# ============================
# TEST SEARCH
# ============================
query = "What is subnetting in computer networks?"

query_vector = model.encode([query]).astype("float32")

k = 3
distances, indices = index.search(query_vector, k)

print("\nTop matches:")
for idx in indices[0]:
    print("-", metadata[idx]["question"])

