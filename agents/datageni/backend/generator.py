"""Schema inference + row generation engine."""
from __future__ import annotations

import hashlib
import json
import os
import random
import re
from dataclasses import dataclass, field
from typing import Any

try:
    from faker import Faker
except ImportError:  # pragma: no cover
    Faker = None  # type: ignore

from .llm_client import call_llm
from .compliance import apply_compliance_to_value


# ─── Config ──────────────────────────────────────────────────────────────────


@dataclass
class GenerationConfig:
    rows_per_entity: int = 50
    seed: int | None = None
    compliance_packs: list[str] = field(default_factory=list)
    use_llm: bool = True
    llm_provider: str | None = None
    llm_model: str | None = None
    llm_api_key: str | None = None
    llm_endpoint: str | None = None
    llm_temperature: float = 0.4
    # "faker"  -> deterministic Faker/random row generation (fast, default)
    # "llm"    -> LLM produces each row (creative, slower, batched)
    engine: str = "faker"

    def __post_init__(self):
        if self.seed is None:
            # Stable across re-runs of the same payload
            self.seed = int(hashlib.sha1(os.urandom(16)).hexdigest()[:8], 16) % (2**32)


# ─── Schema Inference ────────────────────────────────────────────────────────


_SCHEMA_INFERENCE_PROMPT = """You are a test data schema inferrer. Given test case descriptions, identify the data entities and fields that the tests reference, and produce a normalised JSON schema.

Return STRICT JSON of the form:
{
  "entities": [
    {
      "name": "EntityName",
      "description": "...",
      "fields": [
        {
          "name": "field_name",
          "type": "string|int|decimal|bool|date|datetime|uuid",
          "format": "email|phone|name|first_name|last_name|address|city|country|postcode|iban|pan|card|cvv|ssn|url|company|currency|amount|free_text|null",
          "pii": true|false,
          "sensitivity": "PII|PCI|PHI|null",
          "constraints": {"min": 0, "max": 100, "min_length": 1, "max_length": 200, "pattern": null},
          "nullable_pct": 0.0,
          "enum": null,
          "description": "what this field represents"
        }
      ]
    }
  ],
  "relationships": [{"from": "Order.customer_id", "to": "Customer.id"}]
}

Rules:
- Always include a primary "id" field (uuid) for every entity if not already present.
- The `data=` entries are EXPLICIT field hints ("Transfer Amount: 125.50", "Receiver Account Number: ACCT-TEST-90001") — treat each key as evidence of a field, derive its entity, type, and format from the sample value, and cover every distinct key across all test cases.
- Also mine `steps=` and `pre=` text for entities the data hints imply (e.g. transfers/transactions, accounts, recipients) — model EVERY distinct entity the tests exercise, not just the actor.
- Link related entities via the "relationships" array (child FK → parent id).
- Pick `format` based on field semantics. Use "free_text" for unbounded prose fields. Use null for plain primitives.
- Mark `pii=true` when the field is a person identifier, contact detail, government id, or financial card.
- For BFSI domains include reasonable PCI fields when relevant (card numbers, CVV, etc).
- Avoid adding entities the tests don't reference.
- Keep entity names singular and PascalCase. Field names snake_case.
- Output VALID JSON only — no commentary, no markdown fences."""


def _heuristic_schema(test_cases: list[dict], prose: str, sector_hint: str | None) -> dict[str, Any]:
    """Cheap fallback when LLM is disabled or fails."""
    blob = " ".join(
        [
            (tc.get("title") or "") + " "
            + " ".join(tc.get("test_data") or [])
            + " "
            + " ".join(tc.get("steps") or [])
            for tc in test_cases
        ]
    )
    blob += " " + (prose or "")
    blob = blob.lower()

    fields: list[dict[str, Any]] = [
        {"name": "id", "type": "uuid", "format": None, "pii": False, "sensitivity": None,
         "constraints": {}, "nullable_pct": 0, "enum": None, "description": "Primary key"},
        {"name": "email", "type": "string", "format": "email", "pii": True, "sensitivity": "PII",
         "constraints": {}, "nullable_pct": 0, "enum": None, "description": "Email address"},
        {"name": "first_name", "type": "string", "format": "first_name", "pii": True, "sensitivity": "PII",
         "constraints": {}, "nullable_pct": 0, "enum": None, "description": "First name"},
        {"name": "last_name", "type": "string", "format": "last_name", "pii": True, "sensitivity": "PII",
         "constraints": {}, "nullable_pct": 0, "enum": None, "description": "Last name"},
    ]

    entities: list[dict[str, Any]] = []
    relationships: list[dict[str, str]] = []

    # Sector-aware extras
    sector = (sector_hint or "").lower()
    if sector == "bfsi" or "card" in blob or "loan" in blob or "account" in blob:
        fields += [
            {"name": "account_number", "type": "string", "format": "iban", "pii": True, "sensitivity": "PII",
             "constraints": {}, "nullable_pct": 0, "enum": None, "description": "Account number"},
            {"name": "card_number", "type": "string", "format": "pan", "pii": True, "sensitivity": "PCI",
             "constraints": {}, "nullable_pct": 0, "enum": None, "description": "PAN"},
            {"name": "cvv", "type": "string", "format": "cvv", "pii": True, "sensitivity": "PCI",
             "constraints": {}, "nullable_pct": 0, "enum": None, "description": "CVV"},
            {"name": "balance", "type": "decimal", "format": "amount", "pii": False, "sensitivity": None,
             "constraints": {"min": 0, "max": 1_000_000}, "nullable_pct": 0, "enum": None, "description": "Account balance"},
        ]
    if sector == "hls" or "patient" in blob or "diagnos" in blob:
        fields += [
            {"name": "ssn", "type": "string", "format": "ssn", "pii": True, "sensitivity": "PHI",
             "constraints": {}, "nullable_pct": 0, "enum": None, "description": "Social Security Number"},
            {"name": "date_of_birth", "type": "date", "format": None, "pii": True, "sensitivity": "PHI",
             "constraints": {}, "nullable_pct": 0, "enum": None, "description": "DOB"},
        ]
    if "address" in blob or "city" in blob or "postcode" in blob:
        fields += [
            {"name": "street", "type": "string", "format": "address", "pii": True, "sensitivity": "PII",
             "constraints": {}, "nullable_pct": 0, "enum": None, "description": "Street address"},
            {"name": "city", "type": "string", "format": "city", "pii": False, "sensitivity": None,
             "constraints": {}, "nullable_pct": 0, "enum": None, "description": "City"},
        ]

    entities.append(
        {"name": "Customer", "description": "Inferred customer entity (heuristic fallback)", "fields": fields}
    )

    # Transaction-shaped tests (transfers, payments) get a second entity so the
    # fallback isn't customer-only for the most common BFSI suites.
    if any(kw in blob for kw in ("transaction", "transfer", "payment", "debit", "credit", "recipient")):
        entities.append({
            "name": "Transaction",
            "description": "Inferred transaction entity (heuristic fallback)",
            "fields": [
                {"name": "id", "type": "uuid", "format": None, "pii": False, "sensitivity": None,
                 "constraints": {}, "nullable_pct": 0, "enum": None, "description": "Primary key"},
                {"name": "customer_id", "type": "uuid", "format": None, "pii": False, "sensitivity": None,
                 "constraints": {}, "nullable_pct": 0, "enum": None, "description": "FK to Customer"},
                {"name": "source_account", "type": "string", "format": "iban", "pii": True, "sensitivity": "PII",
                 "constraints": {}, "nullable_pct": 0, "enum": None, "description": "Source account"},
                {"name": "receiver_account", "type": "string", "format": "iban", "pii": True, "sensitivity": "PII",
                 "constraints": {}, "nullable_pct": 0, "enum": None, "description": "Receiver account"},
                {"name": "amount", "type": "decimal", "format": "amount", "pii": False, "sensitivity": None,
                 "constraints": {"min": 1, "max": 100_000}, "nullable_pct": 0, "enum": None, "description": "Amount"},
                {"name": "currency", "type": "string", "format": "currency", "pii": False, "sensitivity": None,
                 "constraints": {}, "nullable_pct": 0, "enum": None, "description": "ISO 4217 currency"},
                {"name": "status", "type": "string", "format": None, "pii": False, "sensitivity": None,
                 "constraints": {}, "nullable_pct": 0,
                 "enum": ["submitted", "completed", "declined", "rejected"], "description": "Transaction status"},
                {"name": "created_at", "type": "datetime", "format": None, "pii": False, "sensitivity": None,
                 "constraints": {}, "nullable_pct": 0, "enum": None, "description": "Created timestamp"},
            ],
        })
        relationships.append({"from": "Transaction.customer_id", "to": "Customer.id"})

    return {"entities": entities, "relationships": relationships}


def infer_schema_from_test_cases(
    *,
    test_cases: list[dict],
    prose: str,
    use_llm: bool,
    llm_provider: str | None,
    llm_model: str | None,
    llm_api_key: str | None,
    llm_endpoint: str | None,
    llm_temperature: float,
    sector_hint: str | None,
) -> tuple[dict[str, Any], str]:
    """Returns (schema, source) where source is "llm", "heuristic", or
    "deterministic" — so callers can surface silent LLM fallbacks."""
    if not use_llm:
        return _heuristic_schema(test_cases, prose, sector_hint), "deterministic"

    # Build a compact prompt body. Full excerpts of every test case blow the
    # context and make inference slow enough to trip stream timeouts, so:
    # 1) aggregate the distinct "Key: value" data hints across ALL test cases
    #    (the strongest schema signal, and tiny), and
    # 2) sample a representative subset of clipped excerpts for entity context.
    def _clip(s: Any, n: int) -> str:
        s = str(s)
        return s if len(s) <= n else s[: n - 1] + "…"

    def _clip_list(items: list | None, max_items: int, each: int) -> list[str]:
        return [_clip(x, each) for x in (items or [])[:max_items]]

    hint_samples: dict[str, str] = {}
    for tc in test_cases:
        for hint in tc.get("test_data") or []:
            if ":" in str(hint):
                k, v = str(hint).split(":", 1)
                hint_samples.setdefault(k.strip(), v.strip())
    hints_block = "\n".join(f"- {k}: {_clip(v, 80)}" for k, v in list(hint_samples.items())[:120])

    max_excerpts = 20
    stride = max(1, len(test_cases) // max_excerpts)
    sampled = test_cases[::stride][:max_excerpts]
    excerpts: list[str] = []
    for tc in sampled:
        excerpts.append(
            f"- {_clip(tc.get('title') or tc.get('test_case_id') or 'Test case', 140)}: "
            f"data={_clip_list(tc.get('test_data'), 10, 100)}; "
            f"pre={_clip_list(tc.get('preconditions'), 3, 100)}; "
            f"steps={_clip_list(tc.get('steps'), 5, 120)}; "
            f"expects={_clip(tc.get('expected_result') or '', 160)}"
        )
    body = (
        f"Sector hint: {sector_hint or 'general'}\n"
        + (f"Distinct data fields observed across all {len(test_cases)} test cases:\n{hints_block}\n\n" if hints_block else "")
        + f"Representative test cases ({len(sampled)} of {len(test_cases)}):\n" + "\n".join(excerpts) + "\n\n"
        f"Prose description: {prose or '(none)'}\n"
    )

    try:
        raw = call_llm(
            system=_SCHEMA_INFERENCE_PROMPT,
            user=body,
            provider=llm_provider,
            model=llm_model,
            api_key=llm_api_key,
            endpoint=llm_endpoint,
            temperature=llm_temperature,
            max_tokens=8192,
        )
        parsed = _parse_json(raw)
        if parsed and parsed.get("entities"):
            return parsed, "llm"
        print("[datageni] schema LLM inference returned no parsable entities — falling back to heuristic")
    except Exception as exc:  # noqa: BLE001
        print(f"[datageni] schema LLM inference failed: {exc} — falling back to heuristic")

    return _heuristic_schema(test_cases, prose, sector_hint), "heuristic"


def _parse_json(raw: str) -> dict[str, Any] | None:
    if not raw:
        return None
    s = raw.strip()
    # Strip markdown fences
    s = re.sub(r"^```(?:json)?\s*", "", s)
    s = re.sub(r"\s*```$", "", s)
    try:
        return json.loads(s)
    except Exception:
        # Attempt to extract first JSON object
        m = re.search(r"\{[\s\S]*\}", s)
        if m:
            try:
                return json.loads(m.group(0))
            except Exception:
                return None
    return None


# ─── Row Generation ──────────────────────────────────────────────────────────


def _luhn_check_digit(digits: str) -> str:
    s = 0
    for i, c in enumerate(reversed(digits)):
        n = int(c)
        if i % 2 == 0:
            n *= 2
            if n > 9:
                n -= 9
        s += n
    return str((10 - (s % 10)) % 10)


def _faker_for(seed: int) -> Any:
    if Faker is None:
        return None
    f = Faker()
    Faker.seed(seed)
    return f


def _constraint(constraints: dict[str, Any], key: str, default: Any) -> Any:
    # LLM-inferred schemas may carry explicit nulls ({"min": null}), which
    # .get(key, default) does not fall back on.
    val = constraints.get(key)
    return default if val is None else val


def _generate_value(field: dict[str, Any], rng: random.Random, fk: Any) -> Any:
    fmt = field.get("format")
    ftype = field.get("type", "string")
    constraints = field.get("constraints") or {}
    enum = field.get("enum")

    if enum:
        return rng.choice(enum)

    if ftype == "uuid":
        return str(__import__("uuid").uuid4()) if fk is None else fk.uuid4()
    if ftype == "bool":
        return rng.choice([True, False])

    if fmt == "email":
        return fk.email() if fk else f"user{rng.randint(1, 99999)}@example.com"
    if fmt == "phone":
        return fk.phone_number() if fk else f"+1-555-{rng.randint(1000,9999)}-{rng.randint(1000,9999)}"
    if fmt == "name":
        return fk.name() if fk else f"User {rng.randint(1, 9999)}"
    if fmt == "first_name":
        return fk.first_name() if fk else f"First{rng.randint(1,999)}"
    if fmt == "last_name":
        return fk.last_name() if fk else f"Last{rng.randint(1,999)}"
    if fmt == "address":
        return fk.street_address() if fk else f"{rng.randint(1, 9999)} Main St"
    if fmt == "city":
        return fk.city() if fk else "Springfield"
    if fmt == "country":
        return fk.country() if fk else "United States"
    if fmt == "postcode":
        return fk.postcode() if fk else f"{rng.randint(10000, 99999)}"
    if fmt == "company":
        return fk.company() if fk else f"Acme {rng.randint(1, 999)} Inc"
    if fmt == "url":
        return fk.url() if fk else "https://example.com"
    if fmt == "iban":
        return fk.iban() if fk else f"GB{rng.randint(10,99)}ZENS{rng.randint(10**13, 10**14-1)}"
    if fmt == "pan" or fmt == "card":
        # Always Luhn-valid; use a test BIN range so it's clearly synthetic
        prefix = "4111" + "".join(str(rng.randint(0, 9)) for _ in range(11))
        return prefix + _luhn_check_digit(prefix)
    if fmt == "cvv":
        return f"{rng.randint(100, 999)}"
    if fmt == "ssn":
        return f"{rng.randint(900, 999)}-{rng.randint(10, 99)}-{rng.randint(1000, 9999)}"
    if fmt == "currency":
        return rng.choice(["USD", "EUR", "GBP", "INR", "AUD"])
    if fmt == "amount":
        lo = float(_constraint(constraints, "min", 0))
        hi = float(_constraint(constraints, "max", 10_000))
        return round(rng.uniform(lo, hi), 2)
    if fmt == "free_text":
        return fk.sentence(nb_words=12) if fk else "Synthetic free-text content."

    # Fall through by type
    if ftype == "int":
        lo = int(_constraint(constraints, "min", 0))
        hi = int(_constraint(constraints, "max", 1_000))
        return rng.randint(lo, max(lo, hi))
    if ftype == "decimal":
        lo = float(_constraint(constraints, "min", 0))
        hi = float(_constraint(constraints, "max", 1_000))
        return round(rng.uniform(lo, hi), 2)
    if ftype == "date":
        return (fk.date() if fk else "2024-01-01")
    if ftype == "datetime":
        return (fk.iso8601() if fk else "2024-01-01T00:00:00Z")

    # default string
    min_len = int(_constraint(constraints, "min_length", 4))
    max_len = int(_constraint(constraints, "max_length", 16))
    n = rng.randint(min_len, max(min_len, max_len))
    return "".join(rng.choices("abcdefghijklmnopqrstuvwxyz", k=n))


def generate_dataset(
    *,
    schema: dict[str, Any],
    test_cases: list[dict],
    config: GenerationConfig,
    progress_cb: Any = None,  # cb(frac: float, message: str) — frac ∈ [0, 1]
) -> tuple[dict[str, list[dict]], dict[str, list[dict]]]:
    rng = random.Random(config.seed)
    fk = _faker_for(config.seed or 0)

    records: dict[str, list[dict]] = {}
    use_llm_engine = config.engine == "llm"
    entities = schema.get("entities", [])
    ent_total = max(len(entities), 1)

    def _notify(ent_idx: int, batch_frac: float, message: str) -> None:
        if progress_cb:
            progress_cb(min((ent_idx + batch_frac) / ent_total, 1.0), message)

    for ent_idx, entity in enumerate(entities):
        ent_name = entity["name"]
        rows: list[dict] = []
        _notify(ent_idx, 0.0, f"Generating rows: {ent_name} ({ent_idx + 1}/{ent_total})")

        if use_llm_engine:
            try:
                rows = _llm_generate_rows(
                    entity, config,
                    on_batch=lambda done, total, n=ent_name, i=ent_idx: _notify(
                        i, done / max(total, 1), f"{n}: LLM batch {done}/{total}"
                    ),
                )
            except Exception as exc:  # pragma: no cover — fall back to faker if LLM fails
                print(f"[datageni] LLM row generation failed for {ent_name}: {exc}; falling back to faker")
                rows = []

        # Faker fallback / top-up — also the default path when engine="faker".
        # A partial LLM result (some batches failed) keeps what it produced and
        # fills the shortfall instead of discarding it.
        while len(rows) < config.rows_per_entity:
            row: dict[str, Any] = {}
            for field in entity.get("fields", []):
                np = float(field.get("nullable_pct") or 0.0)
                if np > 0 and rng.random() < np:
                    row[field["name"]] = None
                    continue
                row[field["name"]] = _generate_value(field, rng, fk)
            rows.append(row)

        # Compliance masking is always applied (post-generation), regardless of engine
        for row in rows:
            for field in entity.get("fields", []):
                fname = field["name"]
                if fname in row and row[fname] is not None:
                    row[fname] = apply_compliance_to_value(row[fname], field, config.compliance_packs)

        records[ent_name] = rows[: config.rows_per_entity]

    # ── Referential integrity ────────────────────────────────────────────
    # Entities are generated independently (separate LLM batches / faker
    # streams), so foreign keys never line up on their own — and compliance
    # masking can rewrite the child side but not the parent. Fix both by
    # deduping primary keys, then rewiring every FK to a real parent key
    # AFTER masking so the copied values are final.
    _dedupe_primary_keys(schema, records)
    _enforce_relationships(schema, records, rng)

    # Test-case → data map: for each test case, pick a random row index from
    # each entity referenced. Phase-1 keeps this simple — every test case maps
    # to one row per entity.
    test_case_to_data_map: dict[str, list[dict]] = {}
    for tc in test_cases:
        tc_id = tc.get("test_case_id") or ""
        if not tc_id:
            continue
        mappings: list[dict] = []
        for ent_name, rows in records.items():
            if not rows:
                continue
            idx = rng.randrange(len(rows))
            mappings.append({"entity": ent_name, "rowIndex": idx})
        test_case_to_data_map[tc_id] = mappings

    return records, test_case_to_data_map


# ─── Referential integrity ───────────────────────────────────────────────────


def _snake(name: str) -> str:
    return re.sub(r"(?<!^)(?=[A-Z])", "_", name).lower()


def _primary_key_field(entity: dict[str, Any]) -> str:
    fields = entity.get("fields", [])
    names = [f["name"] for f in fields]
    ent_snake = _snake(entity.get("name", ""))
    for candidate in ("id", f"{ent_snake}_id"):
        if candidate in names:
            return candidate
    for f in fields:
        if f.get("type") == "uuid":
            return f["name"]
    return names[0] if names else "id"


def _relationship_pairs(schema: dict[str, Any]) -> list[tuple[str, str, str, str]]:
    """(child_entity, fk_field, parent_entity, pk_field) pairs from the
    declared relationships, plus a <parent>_id naming-convention fallback for
    relationships the schema-inference LLM omitted."""
    entities = {e["name"]: e for e in schema.get("entities", [])}
    pairs: list[tuple[str, str, str, str]] = []
    seen: set[tuple[str, str]] = set()

    for rel in schema.get("relationships") or []:
        frm, to = str(rel.get("from", "")), str(rel.get("to", ""))
        if "." not in frm or "." not in to:
            continue
        child_ent, fk_field = frm.split(".", 1)
        parent_ent, pk_field = to.split(".", 1)
        if child_ent in entities and parent_ent in entities and child_ent != parent_ent:
            pairs.append((child_ent, fk_field, parent_ent, pk_field))
            seen.add((child_ent, fk_field))

    for ent in entities.values():
        for f in ent.get("fields", []):
            fname = f["name"]
            if not fname.endswith("_id") or (ent["name"], fname) in seen:
                continue
            parent = next(
                (n for n in entities if n != ent["name"] and _snake(n) == fname[:-3]),
                None,
            )
            if parent:
                pairs.append((ent["name"], fname, parent, _primary_key_field(entities[parent])))
                seen.add((ent["name"], fname))
    return pairs


def _dedupe_primary_keys(schema: dict[str, Any], records: dict[str, list[dict]]) -> None:
    """LLM batches occasionally repeat primary keys; replace duplicates with
    fresh uuids so parent keys are unique before FKs are wired to them."""
    from uuid import uuid4

    for ent in schema.get("entities", []):
        rows = records.get(ent["name"]) or []
        pk = _primary_key_field(ent)
        if not rows or pk not in rows[0]:
            continue
        seen: set[Any] = set()
        for row in rows:
            v = row.get(pk)
            if v is None or v in seen:
                row[pk] = str(uuid4())
            seen.add(row[pk])


def _enforce_relationships(
    schema: dict[str, Any],
    records: dict[str, list[dict]],
    rng: random.Random,
) -> None:
    """Overwrite each child FK with a key sampled from the parent's generated
    rows. FKs that came out None stay None only when the field is declared
    nullable — otherwise the LLM simply omitted the value and we fill it."""
    entities = {e["name"]: e for e in schema.get("entities", [])}
    for child_ent, fk_field, parent_ent, pk_field in _relationship_pairs(schema):
        child_rows = records.get(child_ent) or []
        parent_rows = records.get(parent_ent) or []
        if not child_rows or not parent_rows:
            continue
        # The declared pk may not survive schema normalisation (e.g. the LLM
        # declares Customer.customer_id but emits the column as "id").
        if pk_field not in parent_rows[0]:
            pk_field = _primary_key_field(entities[parent_ent])
            if pk_field not in parent_rows[0]:
                continue
        keys = [r[pk_field] for r in parent_rows if r.get(pk_field) is not None]
        if not keys:
            continue
        fk_spec = next(
            (f for f in entities[child_ent].get("fields", []) if f["name"] == fk_field),
            None,
        )
        fk_nullable = bool(float((fk_spec or {}).get("nullable_pct") or 0.0))
        for row in child_rows:
            if fk_field not in row:
                continue
            if row[fk_field] is None and fk_nullable:
                continue
            row[fk_field] = rng.choice(keys)


# ─── LLM row generation ──────────────────────────────────────────────────────


_LLM_ROW_PROMPT = """You are a synthetic test data generator. Produce realistic but FICTIONAL rows that match the given entity schema.

Return STRICT JSON: an array of {row_count} row objects. Each object must contain EXACTLY these fields with values matching the declared type/format:

{schema_block}

Rules:
- Output a JSON array only — no commentary, no markdown fences, no trailing text.
- Values must satisfy the declared type AND format (e.g. real-looking emails, valid-looking phone numbers in E.164, Luhn-valid PANs if format is "pan", ISO 4217 currency codes if format is "currency").
- Vary values across rows — no repetition unless the field has an `enum`.
- Respect `constraints` (min/max for numbers, min_length/max_length for strings).
- For `enum` fields pick only from the listed values.
- NEVER use real personal data — names, emails, addresses must be obviously synthetic.
- Use ISO 8601 for dates (YYYY-MM-DD) and datetimes (YYYY-MM-DDTHH:MM:SSZ)."""


def _llm_generate_rows(
    entity: dict[str, Any],
    config: GenerationConfig,
    on_batch: Any = None,  # cb(batches_done: int, batches_total: int)
) -> list[dict]:
    """Generate every row for `entity` via the configured LLM, batched.
    A failing batch keeps the rows collected so far (caller tops up with
    faker) instead of throwing the whole entity away."""
    fields = entity.get("fields", [])
    if not fields:
        return []

    schema_block = json.dumps(
        {"entity": entity.get("name"), "fields": fields},
        indent=2,
    )

    # Batch to keep prompts within reasonable token limits. ~30 rows/call is a
    # safe ceiling for most models; tune via env if needed.
    batch_size = int(os.getenv("DATAGENI_LLM_BATCH_SIZE", "30"))
    batches_total = -(-config.rows_per_entity // batch_size)  # ceil div
    batches_done = 0
    remaining = config.rows_per_entity
    collected: list[dict] = []

    while remaining > 0:
        ask = min(batch_size, remaining)
        prompt = _LLM_ROW_PROMPT.replace("{row_count}", str(ask)).replace(
            "{schema_block}", schema_block
        )

        try:
            raw = call_llm(
                system=prompt,
                user=f"Generate {ask} rows for entity '{entity.get('name')}'. Return ONLY a JSON array.",
                provider=config.llm_provider,
                model=config.llm_model,
                api_key=config.llm_api_key,
                endpoint=config.llm_endpoint,
                temperature=max(config.llm_temperature, 0.7),  # row generation benefits from variety
                max_tokens=8192,
            )
        except Exception as exc:  # noqa: BLE001
            print(f"[datageni] LLM batch failed for {entity.get('name')}: {exc}; "
                  f"keeping {len(collected)} rows, topping up with faker")
            break

        batches_done += 1
        if on_batch:
            on_batch(batches_done, batches_total)

        rows = _parse_llm_rows(raw, fields)
        if not rows:
            # If the LLM gave us nothing parsable in this batch, bail to faker.
            break
        collected.extend(rows)
        remaining -= len(rows)

        # Guard against pathological cases where the LLM keeps returning rows
        # but never enough to make progress.
        if len(rows) < ask // 4:
            break

    return collected


def _parse_llm_rows(raw: str, fields: list[dict]) -> list[dict]:
    """Best-effort JSON-array extraction from an LLM response."""
    if not raw:
        return []
    text = raw.strip()
    # Strip markdown fences if the model ignored the no-fence rule.
    if text.startswith("```"):
        text = re.sub(r"^```[a-zA-Z]*\n?", "", text)
        text = re.sub(r"\n?```$", "", text)
    # Try direct parse first.
    try:
        data = json.loads(text)
    except json.JSONDecodeError:
        # Fall back to extracting the first top-level array.
        match = re.search(r"\[\s*\{.*\}\s*\]", text, re.DOTALL)
        if not match:
            return []
        try:
            data = json.loads(match.group(0))
        except json.JSONDecodeError:
            return []

    if not isinstance(data, list):
        return []

    field_names = [f["name"] for f in fields]
    cleaned: list[dict] = []
    for item in data:
        if not isinstance(item, dict):
            continue
        # Keep only declared fields; fill missing with None so the row still
        # matches the schema shape.
        row = {name: item.get(name) for name in field_names}
        cleaned.append(row)
    return cleaned
