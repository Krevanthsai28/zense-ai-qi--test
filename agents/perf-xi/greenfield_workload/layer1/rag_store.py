"""
Layer 1 — RAG Vector Store
Embeds chunks using ChromaDB's built-in ONNX MiniLM embedder and indexes them
in ChromaDB.  No Ollama dependency — works with any LLM provider.

Domain isolation model (fixes stale-domain contamination):
  - current_run collection   : chunks from the document uploaded this run
  - domain_knowledge collection: reusable benchmarks/patterns, domain-tagged
  Retrieval ALWAYS queries current_run first, then domain_knowledge only when
  the stored domain matches the active run's domain.  Cross-domain chunks are
  hard-blocked before they reach the LLM prompt.
"""

import os
import shutil
from typing import Any, Dict, List, Optional
import chromadb
from chromadb.utils import embedding_functions
from layer1.chunker import Chunk
from config.settings import (
    CHROMA_PERSIST_DIR,
    COLLECTION_NAME,
    CURRENT_RUN_COLLECTION,
    DOMAIN_KB_COLLECTION,
    TOP_K_RESULTS,
    DOMAIN_KEYWORDS,
)


# ── Domain detection ──────────────────────────────────────────────────────────

def detect_domain(text_sample: str) -> str:
    """Classify a text sample into a known domain using keyword frequency.

    Returns the best-matching domain key from DOMAIN_KEYWORDS, or 'unknown'.
    Prints the detected domain so contamination is immediately visible.
    """
    text_lower = text_sample.lower()
    scores: Dict[str, int] = {}
    for domain, keywords in DOMAIN_KEYWORDS.items():
        scores[domain] = sum(1 for kw in keywords if kw in text_lower)

    best_domain = max(scores, key=lambda d: scores[d]) if scores else "generic"
    best_score = scores.get(best_domain, 0)

    # If no domain has even a single keyword match, treat as generic enterprise doc
    if best_score == 0:
        best_domain = "generic"

    print(f"[DOMAIN DETECTION] scores={scores} -> detected_domain='{best_domain}' (score={best_score})")
    return best_domain


def detect_domain_from_sections(sections: list) -> str:
    """Detect domain from the full document content (all sections, up to 50 000 chars).

    Sampling only the first few sections misses domain keywords that typically
    appear after introductory boilerplate (cover page, TOC, revision history).
    Using the whole document prevents the false-'generic' fall-through.
    """
    sample = " ".join(
        s.heading + " " + s.content for s in sections
    )[:50000]
    return detect_domain(sample)


# ── Document Type Classification ──────────────────────────────────────────────

# Maps document type → characteristic signals (lower-case phrases)
DOC_TYPE_SIGNALS: Dict[str, List[str]] = {
    "nfr_strategy": [
        "non-functional requirement", "nfr", "performance requirement",
        "availability requirement", "sla", "service level agreement",
        "response time target", "throughput target", "latency budget",
        "performance budget", "capacity requirement", "nfr strategy",
        "quality attribute", "reliability requirement", "performance specification",
        "load requirement", "scalability requirement", "recovery time objective",
        "rto", "rpo", "mttr", "mtbf", "performance nfr", "non functional",
    ],
    "architecture": [
        "architecture decision", "component diagram", "deployment diagram",
        "high level design", "low level design", "hld", "lld",
        "technical architecture", "solution architecture", "infrastructure design",
        "microservice", "api gateway", "load balancer", "database design",
        "technology stack", "system design document", "adr",
        "architecture document", "system architecture",
    ],
    "frd": [
        "functional requirement document", "functional specification",
        "functional design document", "frd", "feature specification",
        "functional requirement", "functional scope",
    ],
    "user_stories": [
        "user story", "as a user i want", "given when then",
        "gherkin", "acceptance criteria", "sprint backlog",
        "epic", "story points", "as an", "so that i can",
    ],
    "api_spec": [
        "openapi", "swagger", "api specification", "rest api",
        "graphql schema", "request body", "response schema",
        "api contract", "http method", "status code", "api reference",
        "endpoint definition", "api documentation",
    ],
    "brd": [
        "business requirement document", "brd",
        "business rules", "business objective", "stakeholder requirement",
        "business case", "business process", "functional scope",
        "user journey", "business requirement",
    ],
}

DOC_TYPE_LABELS: Dict[str, str] = {
    "brd":           "Business Requirements Document (BRD)",
    "nfr_strategy":  "NFR / Performance Strategy Document",
    "architecture":  "Architecture / Design Document",
    "frd":           "Functional Requirements Document (FRD)",
    "user_stories":  "User Stories / Agile Backlog",
    "api_spec":      "API Specification",
    "generic":       "General Document",
}


def classify_document_type(sections: list) -> str:
    """Classify what KIND of document was uploaded (independent of domain).

    Returns one of: brd | nfr_strategy | architecture | frd | user_stories | api_spec | generic
    """
    sample = " ".join(
        (getattr(s, "heading", "") + " " + getattr(s, "content", ""))
        for s in sections
    )[:40000].lower()

    scores: Dict[str, int] = {}
    for dt, signals in DOC_TYPE_SIGNALS.items():
        scores[dt] = sum(1 for sig in signals if sig in sample)

    best = max(scores, key=lambda d: scores[d]) if scores else "generic"
    best_score = scores.get(best, 0)
    result = best if best_score > 0 else "generic"
    print(f"[DOC TYPE] scores={scores} -> detected_type='{result}' ({DOC_TYPE_LABELS.get(result, result)})")
    return result


class RAGStore:
    """Local vector store using ChromaDB + built-in ONNX MiniLM embeddings.

    Each run uses an isolated `current_run` collection that is wiped and
    re-created per run so no stale embeddings from prior domains survive.
    Domain knowledge lives in a separate collection and is only retrieved
    when its stored `domain` metadata matches the active run domain.
    """

    def __init__(
        self,
        reset: bool = False,
        chroma_dir: Optional[str] = None,
        run_id: str = "",
        domain: str = "unknown",
    ):
        """Initialise the vector store.

        Args:
            reset:      If True, delete the existing store and start fresh.
            chroma_dir: Override the ChromaDB persistence directory.
            run_id:     Unique identifier for the current pipeline run.
            domain:     Detected domain for this run (e.g. "healthcare").
        """
        self._chroma_dir = chroma_dir or CHROMA_PERSIST_DIR
        self._run_id = run_id
        self._domain = domain

        if reset and os.path.exists(self._chroma_dir):
            shutil.rmtree(self._chroma_dir)

        os.makedirs(self._chroma_dir, exist_ok=True)

        # Built-in ONNX MiniLM — downloads once (~20 MB), no extra deps
        self._ef = embedding_functions.DefaultEmbeddingFunction()

        # Persistent ChromaDB client
        self.client = chromadb.PersistentClient(path=self._chroma_dir)

        # ── current_run collection: ALWAYS wiped on new run ──────────────────
        # This is the primary fix for stale-domain contamination.
        # Every run starts with a clean slate for current-run data.
        try:
            self.client.delete_collection(name=CURRENT_RUN_COLLECTION)
            print(f"[RAG STORE] Cleared previous '{CURRENT_RUN_COLLECTION}' collection (stale-domain wipe)")
        except Exception:
            pass  # collection didn't exist yet — fine

        self.collection = self.client.get_or_create_collection(
            name=CURRENT_RUN_COLLECTION,
            embedding_function=self._ef,  # type: ignore[arg-type]
            metadata={"hnsw:space": "cosine"},
        )
        print(f"[RAG STORE] Active collection: '{CURRENT_RUN_COLLECTION}' | run_id='{run_id}' | domain='{domain}'")

        # ── domain_knowledge collection: persistent, domain-filtered on read ─
        self._domain_kb = self.client.get_or_create_collection(
            name=DOMAIN_KB_COLLECTION,
            embedding_function=self._ef,  # type: ignore[arg-type]
            metadata={"hnsw:space": "cosine"},
        )

        # Legacy collection kept so old data is not lost (never queried here)
        self._legacy = self.client.get_or_create_collection(
            name=COLLECTION_NAME,
            embedding_function=self._ef,  # type: ignore[arg-type]
            metadata={"hnsw:space": "cosine"},
        )

    # ── Indexing ──────────────────────────────────────────────────────────────

    def index_chunks(self, chunks: List[Chunk]) -> int:
        """Embed and index current-run chunks into the `current_run` collection.

        All chunks go into the isolated current_run collection only.
        Returns number of chunks indexed.
        """
        if not chunks:
            return 0

        ids        = [chunk.chunk_id    for chunk in chunks]
        documents  = [chunk.text        for chunk in chunks]
        metadatas  = [chunk.to_metadata() for chunk in chunks]

        print(f"[RAG STORE] Indexing {len(ids)} chunks into '{CURRENT_RUN_COLLECTION}' "
              f"(domain='{self._domain}', run_id='{self._run_id}')")

        # ChromaDB batches embeds internally; still cap at 500 for safety
        batch_size = 500
        for i in range(0, len(ids), batch_size):
            end = min(i + batch_size, len(ids))
            self.collection.upsert(
                ids=ids[i:end],
                documents=documents[i:end],
                metadatas=metadatas[i:end],  # type: ignore[arg-type]
            )

        return len(ids)

    # ── Retrieval ─────────────────────────────────────────────────────────────

    def query(
        self,
        query_text: str,
        top_k: Optional[int] = None,
        chunk_type: Optional[str] = None,
        include_domain_kb: bool = False,
    ) -> List[Dict[str, Any]]:
        """Query the vector store with strict domain isolation.

        Retrieval priority:
          1. current_run collection only (always)
          2. domain_knowledge collection (only if include_domain_kb=True AND
             stored domain == active run domain)
          Cross-domain chunks are hard-blocked before returning.

        Args:
            query_text:       The search query.
            top_k:            Number of results to return.
            chunk_type:       Filter by "section" or "paragraph" (optional).
            include_domain_kb: Also query domain knowledge (same domain only).
        """
        if top_k is None:
            top_k = TOP_K_RESULTS

        where_filter: Optional[Dict] = {"chunk_type": chunk_type} if chunk_type else None

        print(f"[RETRIEVAL] collection='{CURRENT_RUN_COLLECTION}' | "
              f"domain_filter='{self._domain}' | "
              f"where_filter={where_filter} | "
              f"query='{query_text[:80]}'")

        # ── Step 1: query current_run ─────────────────────────────────────────
        results = self.collection.query(
            query_texts=[query_text],
            n_results=min(top_k, max(1, self.collection.count())),
            where=where_filter,  # type: ignore[arg-type]
            include=["documents", "metadatas", "distances"],
        )

        formatted = self._format_results(results, expected_domain=self._domain)

        # ── Step 2: optionally include same-domain knowledge ──────────────────
        if include_domain_kb and self._domain != "unknown":
            kb_count = self._domain_kb.count()
            if kb_count > 0:
                domain_filter: Dict = {"domain": self._domain}
                if chunk_type:
                    domain_filter["chunk_type"] = chunk_type  # type: ignore[assignment]

                print(f"[RETRIEVAL] Also querying '{DOMAIN_KB_COLLECTION}' "
                      f"with domain_filter={domain_filter}")
                kb_results = self._domain_kb.query(
                    query_texts=[query_text],
                    n_results=min(top_k, max(1, kb_count)),
                    where=domain_filter,  # type: ignore[arg-type]
                    include=["documents", "metadatas", "distances"],
                )
                kb_formatted = self._format_results(kb_results, expected_domain=self._domain)
                formatted.extend(kb_formatted)

        # Sort combined results by relevance
        formatted.sort(key=lambda x: x["relevance_score"], reverse=True)
        return formatted[:top_k]

    def _format_results(
        self,
        results: Any,
        expected_domain: str,
    ) -> List[Dict[str, Any]]:
        """Format raw Chroma results and hard-block cross-domain chunks."""
        formatted = []
        if not (results and results["documents"] and results["documents"][0]):
            return formatted

        for doc, meta, dist in zip(
            results["documents"][0],
            results["metadatas"][0],  # type: ignore[index]
            results["distances"][0],  # type: ignore[index]
        ):
            chunk_domain = (meta or {}).get("domain", "unknown")

            # ── Hard block: reject chunks from a different known domain ────────
            # "generic" docs and "generic" chunks are never blocked — they are
            # domain-agnostic enterprise content that is safe to mix.
            if (
                expected_domain not in ("generic", "unknown")
                and chunk_domain not in ("generic", "unknown")
                and chunk_domain != expected_domain
            ):
                print(f"[DOMAIN BLOCK] Blocked chunk from domain='{chunk_domain}' "
                      f"(active domain='{expected_domain}') | "
                      f"source='{(meta or {}).get('document_name', '?')}' | "
                      f"text='{doc[:60]}'")
                continue

            formatted.append({
                "text": doc,
                "metadata": meta,
                "distance": dist,
                "relevance_score": round(1 - dist, 3),
            })

        return formatted

    def multi_query(
        self,
        queries: List[str],
        top_k: Optional[int] = None,
        include_domain_kb: bool = False,
    ) -> List[Dict[str, Any]]:
        """Run multiple queries and merge results (deduplicated).

        This is the key capability for Layer 2 — multiple targeted queries
        per extraction category to maximise recall.
        """
        seen_texts = set()
        all_results = []

        for q in queries:
            for r in self.query(q, top_k=top_k or TOP_K_RESULTS, include_domain_kb=include_domain_kb):
                key = r["text"][:200]
                if key not in seen_texts:
                    seen_texts.add(key)
                    all_results.append(r)

        all_results.sort(key=lambda x: x["relevance_score"], reverse=True)
        return all_results

    # ── Stats ─────────────────────────────────────────────────────────────────

    def get_stats(self) -> Dict[str, Any]:
        """Return stats about the vector store."""
        return {
            "total_chunks": self.collection.count(),
            "collection_name": CURRENT_RUN_COLLECTION,
            "active_domain": self._domain,
            "run_id": self._run_id,
            "embedding_model": "ONNXMiniLM_L6_V2 (built-in)",
            "persist_directory": self._chroma_dir,
        }
