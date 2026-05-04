"""
Layer 1 — RAG Vector Store
Embeds chunks using ChromaDB's built-in ONNX MiniLM embedder and indexes them
in ChromaDB.  No Ollama dependency — works with any LLM provider.

If you previously used Ollama embeddings, wipe the ChromaDB collection first
(use the "Reset vector store" toggle) so the embeddings are re-generated with
the new model.
"""

import math
import os
import re
import shutil
from typing import List, Dict, Tuple
import chromadb
from chromadb.utils import embedding_functions
from layer1.chunker import Chunk
from config.settings import CHROMA_PERSIST_DIR, COLLECTION_NAME, TOP_K_RESULTS


# ── Domain keyword dictionaries ─────────────────────────────────────────────
# Covers BFSI, TMT, HLS, MCS sectors and their sub-domains.

_DOMAIN_KEYWORDS: Dict[str, List[str]] = {
    # BFSI sector
    "Banking / Fintech": [
        "loan", "borrower", "credit score", "risk assessment", "interest rate",
        "bank account", "transaction", "repayment", "mortgage", "deposit", "withdrawal",
        "banking", "fintech", "ledger", "debit", "credit", "wire transfer",
        "overdraft", "collateral", "amortization", "fico", "underwriting",
        "kyc", "aml", "anti-money laundering", "know your customer",
        "payment gateway", "clearing", "settlement", "forex", "currency",
        "savings account", "checking account", "atm", "swift", "iban",
        "credit card", "loan origination", "disbursement",
        "transfer", "beneficiary", "balance", "payment", "fund",
        "bank", "interest", "neft", "rtgs", "upi", "ifsc",
    ],
    "Insurance": [
        "policy", "premium", "claim", "underwriting", "actuarial",
        "beneficiary", "coverage", "deductible", "insured", "insurer",
        "reinsurance", "endorsement", "rider", "exclusion", "policyholder",
        "loss ratio", "adjuster", "subrogation", "indemnity", "annuity",
        "liability", "peril", "renewal",
    ],
    # HLS sector
    "Healthcare": [
        "patient", "provider", "diagnosis", "clinical", "treatment",
        "medical record", "ehr", "emr", "hipaa", "prescription", "dosage",
        "pharmacy", "lab result", "vitals", "appointment", "referral",
        "discharge", "icd", "cpt", "fhir", "hl7", "telehealth",
        "insurance claim", "copay", "deductible", "prior authorization",
        "prognosis", "symptom", "chronic", "acute care",
    ],
    # TMT sector
    "Telecom": [
        "subscriber", "sim card", "roaming", "bandwidth", "data plan",
        "call record", "cdr", "network", "base station", "5g", "lte",
        "mobile number", "portability", "voip", "telecom", "handset",
        "prepaid", "postpaid", "recharge", "tariff", "carrier",
    ],
    "Gaming & Interactive Entertainment": [
        "game", "player", "gameplay", "game mode", "multiplayer", "single player",
        "matchmaking", "leaderboard", "score", "level", "quest", "mission",
        "character", "avatar", "npc", "boss fight", "loot", "inventory",
        "game engine", "unity", "unreal engine", "fps", "rpg", "mmorpg",
        "esports", "tournament", "ranked", "competitive",
        "lobby", "spawn", "respawn", "power-up", "health bar", "xp",
        "experience points", "skill tree", "crafting", "in-game",
        "microtransaction", "loot box", "season pass", "battle pass",
        "co-op", "pvp", "pve", "clan", "guild", "raid",
    ],
    # MCS sector
    "E-Commerce": [
        "shopping cart", "checkout", "product catalog", "sku", "inventory",
        "order fulfillment", "shipping", "wishlist", "add to cart",
        "marketplace", "storefront", "coupon", "discount code", "product listing",
        "return policy", "refund", "payment processing", "merchant",
        "buy now", "price comparison", "customer review", "rating",
        "ecommerce", "e-commerce", "online store", "order", "orders",
        "guest checkout", "cart", "social login",
    ],
    "Logistics": [
        "shipment", "warehouse", "freight", "supply chain", "delivery route",
        "tracking number", "carrier", "last mile", "dispatch", "fleet",
        "bill of lading", "customs", "container", "logistics",
        "inventory management", "pick and pack", "distribution center",
        "consignment", "manifest", "port", "3pl",
    ],
}

# Map detected domain → sector label for logging
_DOMAIN_TO_SECTOR = {
    "Banking / Fintech": "BFSI",
    "Insurance": "BFSI",
    "Healthcare": "HLS",
    "Telecom": "TMT",
    "Gaming & Interactive Entertainment": "TMT",
    "E-Commerce": "MCS",
    "Logistics": "MCS",
}


def _keyword_score(text: str) -> Dict[str, float]:
    """Score each domain by keyword frequency in the text."""
    text_lower = text.lower()
    scores: Dict[str, float] = {}
    for domain, keywords in _DOMAIN_KEYWORDS.items():
        hits = 0
        for kw in keywords:
            if " " in kw:
                hits += len(re.findall(re.escape(kw), text_lower))
            else:
                hits += len(re.findall(r"\b" + re.escape(kw) + r"\b", text_lower))
        if hits > 0:
            scores[domain] = min(1.0, math.log10(hits + 1) / 2)
    return scores


def detect_domain(text: str) -> str:
    """Detect business domain from arbitrary text using keyword analysis.

    Returns a domain string (e.g. 'Banking / Fintech', 'Healthcare') or 'generic'.
    Works without any LLM call — pure keyword-based, so it's provider-agnostic.
    """
    scores = _keyword_score(text)
    if not scores:
        return "generic"
    best_domain = max(scores, key=scores.get)  # type: ignore[arg-type]
    best_score = scores[best_domain]
    if best_score < 0.15:
        return "generic"
    sector = _DOMAIN_TO_SECTOR.get(best_domain, "")
    print(f"   [Domain] Detected: '{best_domain}' (sector={sector}, score={best_score:.3f})")
    return best_domain


def detect_domain_from_sections(sections) -> str:
    """Detect domain from a list of DocumentSection objects.

    Concatenates section content and runs keyword detection.
    """
    combined = " ".join(
        getattr(s, "content", "") for s in (sections or [])
    )[:50000]
    if not combined.strip():
        return "generic"
    return detect_domain(combined)


class RAGStore:
    """Local vector store using ChromaDB + built-in ONNX MiniLM embeddings.

    Uses chromadb's ONNXMiniLM_L6_V2 embedding function which downloads a
    ~20 MB model on first use from HuggingFace.  No Ollama required.
    """

    def __init__(self, reset: bool = False, domain: str = "generic"):
        """Initialise the vector store.

        Args:
            reset: If True, delete the existing store and start fresh.
            domain: Detected business domain (stored for downstream use).
        """
        self._domain = domain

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
