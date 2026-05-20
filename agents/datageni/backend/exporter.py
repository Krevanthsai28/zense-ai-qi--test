"""Export utilities — JSON / CSV / Excel."""
from __future__ import annotations

import base64
import csv
import io
import json
from typing import Any


def to_json(rows: list[dict]) -> str:
    return json.dumps(rows, indent=2, default=str)


def to_csv(rows: list[dict]) -> str:
    if not rows:
        return ""
    headers = list({k for row in rows for k in row.keys()})
    buf = io.StringIO()
    writer = csv.DictWriter(buf, fieldnames=headers, extrasaction="ignore")
    writer.writeheader()
    for r in rows:
        writer.writerow({h: ("" if r.get(h) is None else r.get(h)) for h in headers})
    return buf.getvalue()


def to_excel(records: dict[str, list[dict]]) -> str:
    """Returns base64-encoded .xlsx workbook with one sheet per entity."""
    try:
        from openpyxl import Workbook
    except ImportError:  # pragma: no cover
        raise RuntimeError("openpyxl not installed — Excel export unavailable")

    wb = Workbook()
    wb.remove(wb.active)
    for ent_name, rows in records.items():
        ws = wb.create_sheet(title=(ent_name[:31] or "Sheet"))
        if not rows:
            continue
        headers = list({k for row in rows for k in row.keys()})
        ws.append(headers)
        for r in rows:
            ws.append([r.get(h) if r.get(h) is not None else "" for h in headers])

    if not wb.sheetnames:
        wb.create_sheet("Empty")

    buf = io.BytesIO()
    wb.save(buf)
    buf.seek(0)
    return base64.b64encode(buf.read()).decode("ascii")
