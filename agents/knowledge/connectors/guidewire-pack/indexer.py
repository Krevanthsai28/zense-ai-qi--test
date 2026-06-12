"""
Guidewire Content Pack — Indexer

Bootstraps an Azure AI Search index with the schema in azure-search-index.json
and uploads the starter Guidewire corpus from seed-content.jsonl, then
optionally walks a local directory of customer docs and indexes them with the
same tagging convention.

Usage:
    # Create the index (idempotent) and push the seed corpus
    python indexer.py \\
        --endpoint https://<svc>.search.windows.net \\
        --admin-key <admin-key> \\
        --index-name guidewire \\
        --create-index \\
        --seed

    # Walk a local directory of customer Guidewire docs and index them
    python indexer.py \\
        --endpoint https://<svc>.search.windows.net \\
        --admin-key <admin-key> \\
        --index-name guidewire \\
        --content-root ./customer-guidewire-docs \\
        --default-product ClaimCenter \\
        --default-release 10.2

Once indexed, create a "Guidewire" connector in the Knowledge Base UI pointing
at this index. Templates with `requiredKBConnector: "Guidewire"` will then
auto-lock onto it.

Field naming MUST match agents/knowledge/connectors/azure_search.py
(`title`, `content`, `id`, `url`); tagging fields (`product`, `release`,
`artifactType`, `domain`, `tags`) are read by Auto-PlayPilot's domain-pack
prompt to filter retrieved chunks by product / release.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Iterable

try:
    from azure.core.credentials import AzureKeyCredential
    from azure.search.documents import SearchClient
    from azure.search.documents.indexes import SearchIndexClient
    from azure.search.documents.indexes.models import SearchIndex
except ImportError:
    sys.stderr.write(
        "azure-search-documents is required. Install with: "
        "pip install azure-search-documents==11.6.0b7\n"
    )
    raise


HERE = Path(__file__).parent
SCHEMA_PATH = HERE / "azure-search-index.json"
SEED_PATH = HERE / "seed-content.jsonl"

CHUNK_TARGET_CHARS = 4000          # ~1000 tokens
CHUNK_OVERLAP_CHARS = 400          # ~100 tokens

PRODUCT_HINTS = {
    "claimcenter": "ClaimCenter",
    "policycenter": "PolicyCenter",
    "billingcenter": "BillingCenter",
    "contactmanager": "ContactManager",
    "insurancesuite": "InsuranceSuite",
    "edge": "EdgeAPI",
    "studio": "Studio",
    "gosu": "Gosu",
}

ARTIFACT_HINTS = {
    ".pcf":   "pcf",
    ".gs":    "gosu",
    ".gosu":  "gosu",
    ".yaml":  "rule",
    ".yml":   "rule",
    ".json":  "api-spec",
    ".md":    "docs",
    ".html":  "docs",
    ".txt":   "docs",
}


# ───────────────────────────── helpers ──────────────────────────────────


def _checksum(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def _detect_product(path: Path, default: str | None) -> str:
    p = str(path).lower()
    for hint, product in PRODUCT_HINTS.items():
        if hint in p:
            return product
    return default or "InsuranceSuite"


def _detect_artifact(path: Path) -> str:
    return ARTIFACT_HINTS.get(path.suffix.lower(), "docs")


def _chunk(text: str) -> list[str]:
    """Naive char-window chunker with overlap. Replace with a tokeniser-aware
    chunker (e.g. tiktoken-based) for production volume."""
    if len(text) <= CHUNK_TARGET_CHARS:
        return [text]
    out: list[str] = []
    start = 0
    while start < len(text):
        end = min(start + CHUNK_TARGET_CHARS, len(text))
        out.append(text[start:end])
        if end >= len(text):
            break
        start = end - CHUNK_OVERLAP_CHARS
    return out


# ───────────────────────────── index ops ────────────────────────────────


def ensure_index(endpoint: str, admin_key: str, index_name: str) -> None:
    schema = json.loads(SCHEMA_PATH.read_text())
    # Override the schema's name with the chosen index name.
    schema["name"] = index_name

    idx_client = SearchIndexClient(endpoint=endpoint, credential=AzureKeyCredential(admin_key))
    existing = {idx.name for idx in idx_client.list_indexes()}
    if index_name in existing:
        print(f"[indexer] Index '{index_name}' already exists, skipping create")
        return

    # SDK accepts a dict via SearchIndex.deserialize for forward-compat with
    # the raw REST schema in azure-search-index.json.
    index = SearchIndex.deserialize(schema)
    idx_client.create_index(index)
    print(f"[indexer] Created index '{index_name}'")


def _normalise_doc(doc: dict[str, Any]) -> dict[str, Any]:
    """Apply defaults and the checksum field expected by the schema."""
    doc.setdefault("updatedAt", datetime.now(timezone.utc).isoformat())
    doc.setdefault("tags", [])
    doc["checksum"] = _checksum(doc.get("content", ""))
    return doc


def upload(endpoint: str, admin_key: str, index_name: str, docs: Iterable[dict[str, Any]]) -> int:
    client = SearchClient(endpoint=endpoint, index_name=index_name, credential=AzureKeyCredential(admin_key))
    batch: list[dict[str, Any]] = []
    count = 0
    for doc in docs:
        batch.append(_normalise_doc(doc))
        if len(batch) >= 100:
            client.upload_documents(documents=batch)
            count += len(batch)
            batch = []
    if batch:
        client.upload_documents(documents=batch)
        count += len(batch)
    print(f"[indexer] Uploaded {count} document(s) to '{index_name}'")
    return count


# ───────────────────────────── walkers ──────────────────────────────────


def load_seed() -> Iterable[dict[str, Any]]:
    if not SEED_PATH.exists():
        return []
    for line in SEED_PATH.read_text().splitlines():
        if line.strip():
            yield json.loads(line)


def walk_directory(root: Path, default_product: str | None, default_release: str | None) -> Iterable[dict[str, Any]]:
    """Walk a local directory and emit one document per chunk."""
    for path in sorted(root.rglob("*")):
        if not path.is_file():
            continue
        if path.suffix.lower() not in ARTIFACT_HINTS:
            continue
        try:
            text = path.read_text(encoding="utf-8", errors="ignore")
        except (OSError, UnicodeDecodeError):
            continue
        if not text.strip():
            continue

        product = _detect_product(path, default_product)
        artifact = _detect_artifact(path)
        rel_url = str(path.relative_to(root)).replace(os.sep, "/")

        for i, chunk in enumerate(_chunk(text)):
            yield {
                "id":           f"{_checksum(rel_url)[:12]}-{i:03d}",
                "title":        path.stem if i == 0 else f"{path.stem} (part {i + 1})",
                "content":      chunk,
                "url":          rel_url,
                "product":      product,
                "release":      default_release or "unknown",
                "artifactType": artifact,
                "domain":       "integration" if artifact in {"pcf", "gosu"} else "claim-lifecycle",
                "tags":         [artifact, product.lower()],
            }


# ───────────────────────────── cli ──────────────────────────────────────


def main() -> int:
    p = argparse.ArgumentParser(description="Guidewire content pack indexer")
    p.add_argument("--endpoint", required=True, help="Azure AI Search endpoint, e.g. https://<svc>.search.windows.net")
    p.add_argument("--admin-key", required=True, help="Admin API key")
    p.add_argument("--index-name", default="guidewire")
    p.add_argument("--create-index", action="store_true", help="Create the index if missing")
    p.add_argument("--seed", action="store_true", help="Upload the starter Guidewire corpus")
    p.add_argument("--content-root", type=Path, help="Walk this directory for customer Guidewire docs")
    p.add_argument("--default-product", default=None, help="Fallback product tag when walking a directory")
    p.add_argument("--default-release", default=None, help="Default release tag for walked docs")
    args = p.parse_args()

    if args.create_index:
        ensure_index(args.endpoint, args.admin_key, args.index_name)

    if args.seed:
        upload(args.endpoint, args.admin_key, args.index_name, load_seed())

    if args.content_root:
        if not args.content_root.exists():
            print(f"[indexer] --content-root not found: {args.content_root}", file=sys.stderr)
            return 2
        upload(
            args.endpoint,
            args.admin_key,
            args.index_name,
            walk_directory(args.content_root, args.default_product, args.default_release),
        )

    if not (args.create_index or args.seed or args.content_root):
        p.print_help()
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
