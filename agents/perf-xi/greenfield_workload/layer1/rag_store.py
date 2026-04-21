"""
Layer 1 — RAG Vector Store
Embeds chunks using ChromaDB's built-in ONNX MiniLM embedder and indexes them
in ChromaDB.  No Ollama dependency — works with any LLM provider.

If you previously used Ollama embeddings, wipe the ChromaDB collection first
(use the "Reset vector store" toggle) so the embeddings are re-generated with
the new model.
"""

import os
import shutil
from typing import List, Dict
import chromadb
from chromadb.utils import embedding_functions
from layer1.chunker import Chunk
from config.settings import CHROMA_PERSIST_DIR, COLLECTION_NAME, TOP_K_RESULTS


class RAGStore:
    """Local vector store using ChromaDB + built-in ONNX MiniLM embeddings.

    Uses chromadb's ONNXMiniLM_L6_V2 embedding function which downloads a
    ~20 MB model on first use from HuggingFace.  No Ollama required.
    """

    def __init__(self, reset: bool = False):
        """Initialise the vector store.

        Args:
            reset: If True, delete the existing store and start fresh.
        """
        if reset and os.path.exists(CHROMA_PERSIST_DIR):
            shutil.rmtree(CHROMA_PERSIST_DIR)

        os.makedirs(CHROMA_PERSIST_DIR, exist_ok=True)

        # Built-in ONNX MiniLM — downloads once (~20 MB), no extra deps
        self._ef = embedding_functions.DefaultEmbeddingFunction()

        # Persistent ChromaDB client
        self.client = chromadb.PersistentClient(path=CHROMA_PERSIST_DIR)

        # Collection — attach the embedding function so ChromaDB handles
        # embed-on-insert and embed-on-query automatically.
        self.collection = self.client.get_or_create_collection(
            name=COLLECTION_NAME,
            embedding_function=self._ef,
            metadata={"hnsw:space": "cosine"},
        )

    # ── Indexing ──────────────────────────────────────────────────────────────

    def index_chunks(self, chunks: List[Chunk]) -> int:
        """Embed and index all chunks into the vector store.

        Returns:
            Number of chunks indexed.
        """
        if not chunks:
            return 0

        ids        = [chunk.chunk_id    for chunk in chunks]
        documents  = [chunk.text        for chunk in chunks]
        metadatas  = [chunk.to_metadata() for chunk in chunks]

        # ChromaDB batches embeds internally; still cap at 500 for safety
        batch_size = 500
        for i in range(0, len(ids), batch_size):
            end = min(i + batch_size, len(ids))
            self.collection.upsert(
                ids=ids[i:end],
                documents=documents[i:end],
                metadatas=metadatas[i:end],
            )

        return len(ids)

    # ── Retrieval ─────────────────────────────────────────────────────────────

    def query(self, query_text: str, top_k: int = None, chunk_type: str = None) -> List[Dict]:
        """Query the vector store and return relevant chunks.

        Args:
            query_text: The search query.
            top_k: Number of results to return (default from settings).
            chunk_type: Filter by "section" or "paragraph" (optional).

        Returns:
            List of dicts with 'text', 'metadata', and 'distance' keys.
        """
        if top_k is None:
            top_k = TOP_K_RESULTS

        where_filter = {"chunk_type": chunk_type} if chunk_type else None

        results = self.collection.query(
            query_texts=[query_text],
            n_results=top_k,
            where=where_filter,
            include=["documents", "metadatas", "distances"],
        )

        formatted = []
        if results and results["documents"] and results["documents"][0]:
            for doc, meta, dist in zip(
                results["documents"][0],
                results["metadatas"][0],
                results["distances"][0],
            ):
                formatted.append({
                    "text": doc,
                    "metadata": meta,
                    "distance": dist,
                    "relevance_score": round(1 - dist, 3),
                })

        return formatted

    def multi_query(self, queries: List[str], top_k: int = None) -> List[Dict]:
        """Run multiple queries and merge results (deduplicated).

        This is the key capability for Layer 2 — multiple targeted queries
        per extraction category to maximise recall.
        """
        seen_texts = set()
        all_results = []

        for q in queries:
            for r in self.query(q, top_k=top_k or TOP_K_RESULTS):
                key = r["text"][:200]
                if key not in seen_texts:
                    seen_texts.add(key)
                    all_results.append(r)

        all_results.sort(key=lambda x: x["relevance_score"], reverse=True)
        return all_results

    # ── Stats ─────────────────────────────────────────────────────────────────

    def get_stats(self) -> Dict:
        """Return stats about the vector store."""
        return {
            "total_chunks": self.collection.count(),
            "collection_name": COLLECTION_NAME,
            "embedding_model": "ONNXMiniLM_L6_V2 (built-in)",
            "persist_directory": CHROMA_PERSIST_DIR,
        }
