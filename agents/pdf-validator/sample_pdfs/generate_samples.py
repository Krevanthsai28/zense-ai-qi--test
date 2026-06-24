"""
DocuProof Sample PDF Generator
Generates baseline + candidate PDF pairs for 4 document types:
  1. Monthly Invoice
  2. Test Execution Report (with tables)
  3. Financial Statement
  4. Clinical / Healthcare Summary
"""

from pathlib import Path
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.lib.units import mm, cm
from reportlab.lib import colors
from reportlab.platypus import (
    SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle,
    HRFlowable, KeepTogether
)
from reportlab.lib.enums import TA_LEFT, TA_RIGHT, TA_CENTER, TA_JUSTIFY

OUT = Path(__file__).parent
OUT.mkdir(parents=True, exist_ok=True)

W, H = A4

# ── Shared colour palette ──────────────────────────────────────────────────────
BRAND     = colors.HexColor("#4F46E5")   # indigo
BRAND_LT  = colors.HexColor("#EEF2FF")
MUTED     = colors.HexColor("#6B7280")
BORDER    = colors.HexColor("#E5E7EB")
DANGER    = colors.HexColor("#EF4444")
SUCCESS   = colors.HexColor("#10B981")
WARNING   = colors.HexColor("#F59E0B")
DARK      = colors.HexColor("#111827")
TBL_HEAD  = colors.HexColor("#1E1B4B")

styles = getSampleStyleSheet()

def S(name, **kw):
    """Clone a style with overrides."""
    base = styles[name]
    return ParagraphStyle(
        name + "_custom_" + "_".join(f"{k}{v}" for k, v in kw.items()),
        parent=base, **kw
    )


# ═══════════════════════════════════════════════════════════════════════════════
# TYPE 1 — MONTHLY INVOICE
# ═══════════════════════════════════════════════════════════════════════════════

def build_invoice(path: Path, *, inv_no, inv_date, due_date, items, note=""):
    doc = SimpleDocTemplate(str(path), pagesize=A4,
                            topMargin=18*mm, bottomMargin=18*mm,
                            leftMargin=20*mm, rightMargin=20*mm)
    story = []

    # Header bar
    hdr = Table(
        [[Paragraph(f"<font color='white'><b>ZensaCorp Ltd.</b></font>",
                    S("Normal", fontSize=16, textColor=colors.white)),
          Paragraph(f"<font color='white'><b>INVOICE</b></font>",
                    S("Normal", fontSize=22, textColor=colors.white, alignment=TA_RIGHT))]],
        colWidths=["60%", "40%"]
    )
    hdr.setStyle(TableStyle([
        ("BACKGROUND", (0,0), (-1,-1), BRAND),
        ("TOPPADDING",  (0,0), (-1,-1), 10),
        ("BOTTOMPADDING", (0,0), (-1,-1), 10),
        ("LEFTPADDING",   (0,0), (0,-1), 12),
        ("RIGHTPADDING",  (-1,0), (-1,-1), 12),
        ("VALIGN", (0,0), (-1,-1), "MIDDLE"),
    ]))
    story.append(hdr)
    story.append(Spacer(1, 8*mm))

    # Meta section
    meta = Table([
        [
            # Left — bill to
            Paragraph("<b>Bill To:</b><br/>Acme Testing Solutions<br/>"
                      "12 QA Boulevard, London, EC1A 1BB<br/>"
                      "VAT: GB123456789", S("Normal", fontSize=9, leading=14)),
            # Right — invoice details
            Paragraph(
                f"<b>Invoice No:</b> {inv_no}<br/>"
                f"<b>Invoice Date:</b> {inv_date}<br/>"
                f"<b>Due Date:</b> {due_date}<br/>"
                f"<b>Currency:</b> GBP (£)",
                S("Normal", fontSize=9, leading=14, alignment=TA_RIGHT)
            )
        ]
    ], colWidths=["55%", "45%"])
    meta.setStyle(TableStyle([
        ("VALIGN", (0,0), (-1,-1), "TOP"),
        ("TOPPADDING", (0,0), (-1,-1), 0),
    ]))
    story.append(meta)
    story.append(Spacer(1, 8*mm))
    story.append(HRFlowable(width="100%", thickness=1, color=BORDER))
    story.append(Spacer(1, 5*mm))

    # Line items table
    tbl_data = [["#", "Description", "Qty", "Unit Price", "Amount"]]
    subtotal = 0
    for i, (desc, qty, unit) in enumerate(items, 1):
        amt = qty * unit
        subtotal += amt
        tbl_data.append([
            str(i), desc, str(qty),
            f"£{unit:,.2f}", f"£{amt:,.2f}"
        ])

    vat = subtotal * 0.20
    total = subtotal + vat
    tbl_data += [
        ["", "", "", "Subtotal", f"£{subtotal:,.2f}"],
        ["", "", "", "VAT (20%)", f"£{vat:,.2f}"],
        ["", "", "", Paragraph("<b>Total Due</b>", S("Normal", fontSize=9)),
         Paragraph(f"<b>£{total:,.2f}</b>", S("Normal", fontSize=9))],
    ]

    tbl = Table(tbl_data, colWidths=["5%", "45%", "8%", "20%", "22%"])
    tbl.setStyle(TableStyle([
        ("BACKGROUND",    (0,0), (-1,0), TBL_HEAD),
        ("TEXTCOLOR",     (0,0), (-1,0), colors.white),
        ("FONTNAME",      (0,0), (-1,0), "Helvetica-Bold"),
        ("FONTSIZE",      (0,0), (-1,-1), 9),
        ("ROWBACKGROUNDS",(0,1), (-1,-4), [colors.white, BRAND_LT]),
        ("ALIGN",         (2,0), (-1,-1), "RIGHT"),
        ("LINEBELOW",     (0,0), (-1,0), 0.5, BRAND),
        ("LINEABOVE",     (0,-3), (-1,-3), 0.5, BORDER),
        ("BACKGROUND",    (0,-1), (-1,-1), BRAND_LT),
        ("FONTNAME",      (0,-1), (-1,-1), "Helvetica-Bold"),
        ("TOPPADDING",    (0,0), (-1,-1), 5),
        ("BOTTOMPADDING", (0,0), (-1,-1), 5),
        ("LEFTPADDING",   (0,0), (0,-1), 6),
        ("RIGHTPADDING",  (-1,0), (-1,-1), 6),
        ("GRID",          (0,0), (-1,-4), 0.3, BORDER),
    ]))
    story.append(tbl)
    story.append(Spacer(1, 10*mm))

    # Payment details
    story.append(Paragraph("<b>Payment Details</b>",
                           S("Normal", fontSize=10, textColor=BRAND)))
    story.append(Spacer(1, 3*mm))
    story.append(Paragraph(
        "Bank: National QA Bank &nbsp;|&nbsp; Sort Code: 12-34-56 &nbsp;|&nbsp; "
        "Account: 87654321 &nbsp;|&nbsp; Ref: " + inv_no,
        S("Normal", fontSize=8, textColor=MUTED)
    ))

    if note:
        story.append(Spacer(1, 6*mm))
        story.append(Paragraph(f"<i>Note: {note}</i>",
                               S("Normal", fontSize=8, textColor=MUTED)))

    story.append(Spacer(1, 8*mm))
    story.append(HRFlowable(width="100%", thickness=0.5, color=BORDER))
    story.append(Spacer(1, 3*mm))
    story.append(Paragraph(
        "ZensaCorp Ltd. | Reg. No. 09876543 | VAT GB123456789 | "
        "enquiries@zensacorp.com | +44 20 7946 0958",
        S("Normal", fontSize=7, textColor=MUTED, alignment=TA_CENTER)
    ))

    doc.build(story)
    print(f"  ✓ {path.name}")


INVOICE_ITEMS_BASE = [
    ("AI Test Automation Platform — Monthly Licence", 1, 1200.00),
    ("DeepSpeci Requirement Analysis Module",          1,  450.00),
    ("CaseGeni Test Case Generation — 500 credits",   1,  250.00),
    ("Auto-PlayPilot Script Execution — 200 runs",    1,  320.00),
    ("Secure-Xi Security Scan Pack",                  1,  180.00),
    ("Support & SLA (Standard Tier)",                 1,  150.00),
]

INVOICE_ITEMS_CAND = [
    ("AI Test Automation Platform — Monthly Licence", 1, 1280.00),  # price change
    ("DeepSpeci Requirement Analysis Module",          1,  450.00),
    ("CaseGeni Test Case Generation — 750 credits",   1,  340.00),  # qty+price change
    ("Auto-PlayPilot Script Execution — 300 runs",    1,  420.00),  # qty+price change
    ("Secure-Xi Security Scan Pack",                  1,  180.00),
    ("Support & SLA (Standard Tier)",                 1,  150.00),
    ("Perf-Xi Load Testing Add-on",                   1,  200.00),  # NEW line item
]


# ═══════════════════════════════════════════════════════════════════════════════
# TYPE 2 — TEST EXECUTION REPORT (with tables)
# ═══════════════════════════════════════════════════════════════════════════════

def build_test_report(path: Path, *, run_id, run_date, environment,
                      suite_results, defect_summary, exec_time):
    doc = SimpleDocTemplate(str(path), pagesize=A4,
                            topMargin=18*mm, bottomMargin=18*mm,
                            leftMargin=20*mm, rightMargin=20*mm)
    story = []

    # Title
    story.append(Paragraph("Test Execution Report",
                           S("Title", fontSize=20, textColor=BRAND, spaceAfter=4)))
    story.append(Paragraph(
        f"Run ID: <b>{run_id}</b> &nbsp;|&nbsp; Date: <b>{run_date}</b> &nbsp;|&nbsp; "
        f"Environment: <b>{environment}</b> &nbsp;|&nbsp; Duration: <b>{exec_time}</b>",
        S("Normal", fontSize=9, textColor=MUTED, spaceAfter=6)
    ))
    story.append(HRFlowable(width="100%", thickness=1, color=BRAND))
    story.append(Spacer(1, 6*mm))

    # KPI row
    total = sum(r["total"] for r in suite_results)
    passed = sum(r["passed"] for r in suite_results)
    failed = sum(r["failed"] for r in suite_results)
    skipped = total - passed - failed
    pass_rate = passed / total * 100 if total else 0

    kpi_data = [[
        Paragraph(f"<b>{total}</b><br/><font color='#6B7280' size='8'>Total Tests</font>",
                  S("Normal", fontSize=14, alignment=TA_CENTER)),
        Paragraph(f"<b><font color='#10B981'>{passed}</font></b><br/>"
                  f"<font color='#6B7280' size='8'>Passed</font>",
                  S("Normal", fontSize=14, alignment=TA_CENTER)),
        Paragraph(f"<b><font color='#EF4444'>{failed}</font></b><br/>"
                  f"<font color='#6B7280' size='8'>Failed</font>",
                  S("Normal", fontSize=14, alignment=TA_CENTER)),
        Paragraph(f"<b><font color='#F59E0B'>{skipped}</font></b><br/>"
                  f"<font color='#6B7280' size='8'>Skipped</font>",
                  S("Normal", fontSize=14, alignment=TA_CENTER)),
        Paragraph(f"<b>{pass_rate:.1f}%</b><br/>"
                  f"<font color='#6B7280' size='8'>Pass Rate</font>",
                  S("Normal", fontSize=14, alignment=TA_CENTER)),
    ]]
    kpi = Table(kpi_data, colWidths=["20%"]*5)
    kpi.setStyle(TableStyle([
        ("BOX",        (0,0), (-1,-1), 0.5, BORDER),
        ("INNERGRID",  (0,0), (-1,-1), 0.3, BORDER),
        ("BACKGROUND", (0,0), (-1,-1), BRAND_LT),
        ("TOPPADDING",    (0,0), (-1,-1), 10),
        ("BOTTOMPADDING", (0,0), (-1,-1), 10),
        ("VALIGN",     (0,0), (-1,-1), "MIDDLE"),
    ]))
    story.append(kpi)
    story.append(Spacer(1, 8*mm))

    # Suite breakdown table
    story.append(Paragraph("<b>Test Suite Breakdown</b>",
                           S("Normal", fontSize=11, textColor=BRAND, spaceAfter=4)))

    suite_hdr = [["Suite", "Module", "Total", "Passed", "Failed", "Skipped", "Status"]]
    suite_rows = []
    for r in suite_results:
        sk = r["total"] - r["passed"] - r["failed"]
        status_color = SUCCESS if r["failed"] == 0 else DANGER
        status_txt = "PASS" if r["failed"] == 0 else "FAIL"
        suite_rows.append([
            r["suite"], r["module"],
            str(r["total"]), str(r["passed"]), str(r["failed"]), str(sk),
            Paragraph(f"<b><font color='{status_color.hexval()}'>{status_txt}</font></b>",
                      S("Normal", fontSize=8, alignment=TA_CENTER))
        ])

    suite_tbl = Table(suite_hdr + suite_rows,
                      colWidths=["22%","20%","9%","9%","9%","9%","10%"])
    suite_tbl.setStyle(TableStyle([
        ("BACKGROUND",    (0,0), (-1,0), TBL_HEAD),
        ("TEXTCOLOR",     (0,0), (-1,0), colors.white),
        ("FONTNAME",      (0,0), (-1,0), "Helvetica-Bold"),
        ("FONTSIZE",      (0,0), (-1,-1), 8),
        ("ROWBACKGROUNDS",(0,1), (-1,-1), [colors.white, BRAND_LT]),
        ("ALIGN",         (2,0), (-1,-1), "CENTER"),
        ("GRID",          (0,0), (-1,-1), 0.3, BORDER),
        ("TOPPADDING",    (0,0), (-1,-1), 4),
        ("BOTTOMPADDING", (0,0), (-1,-1), 4),
        ("LEFTPADDING",   (0,0), (0,-1), 6),
    ]))
    story.append(suite_tbl)
    story.append(Spacer(1, 8*mm))

    # Defect summary
    story.append(Paragraph("<b>Defect Summary</b>",
                           S("Normal", fontSize=11, textColor=BRAND, spaceAfter=4)))
    def_hdr = [["Defect ID", "Title", "Severity", "Module", "Status"]]
    def_rows = [[d["id"], d["title"], d["severity"], d["module"], d["status"]]
                for d in defect_summary]
    def_tbl = Table(def_hdr + def_rows,
                    colWidths=["14%","36%","14%","20%","12%"])
    def_tbl.setStyle(TableStyle([
        ("BACKGROUND",    (0,0), (-1,0), TBL_HEAD),
        ("TEXTCOLOR",     (0,0), (-1,0), colors.white),
        ("FONTNAME",      (0,0), (-1,0), "Helvetica-Bold"),
        ("FONTSIZE",      (0,0), (-1,-1), 8),
        ("ROWBACKGROUNDS",(0,1), (-1,-1), [colors.white, BRAND_LT]),
        ("GRID",          (0,0), (-1,-1), 0.3, BORDER),
        ("TOPPADDING",    (0,0), (-1,-1), 4),
        ("BOTTOMPADDING", (0,0), (-1,-1), 4),
        ("LEFTPADDING",   (0,0), (0,-1), 6),
    ]))
    story.append(def_tbl)
    story.append(Spacer(1, 8*mm))

    story.append(HRFlowable(width="100%", thickness=0.5, color=BORDER))
    story.append(Spacer(1, 3*mm))
    story.append(Paragraph(
        "Generated by ZenseAI.QI Platform &nbsp;|&nbsp; Confidential — Internal Use Only",
        S("Normal", fontSize=7, textColor=MUTED, alignment=TA_CENTER)
    ))

    doc.build(story)
    print(f"  ✓ {path.name}")


SUITES_BASE = [
    {"suite":"Login & Auth",      "module":"Authentication", "total":18,"passed":18,"failed":0},
    {"suite":"User Management",   "module":"Admin Panel",    "total":24,"passed":23,"failed":1},
    {"suite":"Payment Gateway",   "module":"Billing",        "total":32,"passed":29,"failed":3},
    {"suite":"API Contracts",     "module":"REST Layer",     "total":45,"passed":45,"failed":0},
    {"suite":"Report Generation", "module":"Analytics",      "total":15,"passed":14,"failed":1},
]
SUITES_CAND = [
    {"suite":"Login & Auth",      "module":"Authentication", "total":18,"passed":18,"failed":0},
    {"suite":"User Management",   "module":"Admin Panel",    "total":24,"passed":24,"failed":0},  # fixed
    {"suite":"Payment Gateway",   "module":"Billing",        "total":32,"passed":27,"failed":5},  # regression
    {"suite":"API Contracts",     "module":"REST Layer",     "total":52,"passed":51,"failed":1},  # expanded
    {"suite":"Report Generation", "module":"Analytics",      "total":15,"passed":14,"failed":1},
    {"suite":"PDF Export",        "module":"DocuProof",      "total":10,"passed":9, "failed":1},  # new suite
]
DEFECTS_BASE = [
    {"id":"DEF-101","title":"Admin: bulk delete fails silently",       "severity":"High",   "module":"Admin Panel",  "status":"Open"},
    {"id":"DEF-102","title":"Payment: 3DS redirect loop on retry",     "severity":"Critical","module":"Billing",     "status":"Open"},
    {"id":"DEF-103","title":"Payment: currency mismatch on GBP/EUR",   "severity":"Medium", "module":"Billing",     "status":"Open"},
    {"id":"DEF-104","title":"Analytics: PDF export missing last page",  "severity":"Low",    "module":"Analytics",   "status":"Open"},
]
DEFECTS_CAND = [
    {"id":"DEF-102","title":"Payment: 3DS redirect loop on retry",     "severity":"Critical","module":"Billing",     "status":"Open"},
    {"id":"DEF-105","title":"Payment: discount code not applied to VAT","severity":"High",   "module":"Billing",     "status":"New"},
    {"id":"DEF-106","title":"Payment: receipt email delay >5 min",     "severity":"Medium", "module":"Billing",     "status":"New"},
    {"id":"DEF-104","title":"Analytics: PDF export missing last page",  "severity":"Low",    "module":"Analytics",   "status":"In Progress"},
    {"id":"DEF-107","title":"DocuProof: OCR fails on rotated image",   "severity":"Medium", "module":"DocuProof",   "status":"New"},
]


# ═══════════════════════════════════════════════════════════════════════════════
# TYPE 3 — FINANCIAL STATEMENT
# ═══════════════════════════════════════════════════════════════════════════════

def build_financial(path: Path, *, period, prepared_date, company,
                    income_items, expense_items, notes_text):
    doc = SimpleDocTemplate(str(path), pagesize=A4,
                            topMargin=18*mm, bottomMargin=18*mm,
                            leftMargin=20*mm, rightMargin=20*mm)
    story = []

    story.append(Paragraph(company,
                           S("Title", fontSize=18, textColor=BRAND, spaceAfter=2)))
    story.append(Paragraph("Statement of Comprehensive Income",
                           S("Normal", fontSize=13, textColor=DARK, spaceAfter=2)))
    story.append(Paragraph(
        f"Period: <b>{period}</b> &nbsp;|&nbsp; Prepared: <b>{prepared_date}</b>",
        S("Normal", fontSize=9, textColor=MUTED, spaceAfter=4)
    ))
    story.append(HRFlowable(width="100%", thickness=1.5, color=BRAND))
    story.append(Spacer(1, 6*mm))

    def money_table(title, items, color):
        story.append(Paragraph(f"<b>{title}</b>",
                               S("Normal", fontSize=10, textColor=color, spaceAfter=3)))
        rows = [["Description", "Amount (£)"]]
        total = 0
        for label, amt in items:
            rows.append([label, f"{amt:,.0f}"])
            total += amt
        rows.append([Paragraph("<b>Total</b>", S("Normal", fontSize=9)),
                     Paragraph(f"<b>{total:,.0f}</b>", S("Normal", fontSize=9, alignment=TA_RIGHT))])
        t = Table(rows, colWidths=["70%", "30%"])
        t.setStyle(TableStyle([
            ("BACKGROUND",    (0,0), (-1,0), color),
            ("TEXTCOLOR",     (0,0), (-1,0), colors.white),
            ("FONTNAME",      (0,0), (-1,0), "Helvetica-Bold"),
            ("FONTSIZE",      (0,0), (-1,-1), 9),
            ("ALIGN",         (1,0), (1,-1), "RIGHT"),
            ("ROWBACKGROUNDS",(0,1), (-1,-2), [colors.white, BRAND_LT]),
            ("BACKGROUND",    (0,-1), (-1,-1), BRAND_LT),
            ("FONTNAME",      (0,-1), (-1,-1), "Helvetica-Bold"),
            ("GRID",          (0,0), (-1,-1), 0.3, BORDER),
            ("TOPPADDING",    (0,0), (-1,-1), 5),
            ("BOTTOMPADDING", (0,0), (-1,-1), 5),
            ("LEFTPADDING",   (0,0), (0,-1), 8),
            ("RIGHTPADDING",  (-1,0), (-1,-1), 8),
            ("LINEABOVE",     (0,-1), (-1,-1), 0.8, color),
        ]))
        story.append(t)
        story.append(Spacer(1, 6*mm))
        return total

    total_income  = money_table("Revenue", income_items, BRAND)
    total_expense = money_table("Operating Expenses", expense_items, colors.HexColor("#DC2626"))

    # Net profit callout
    net = total_income - total_expense
    profit_color = SUCCESS if net >= 0 else DANGER
    net_tbl = Table([[
        Paragraph("Net Profit / (Loss) Before Tax",
                  S("Normal", fontSize=11, textColor=DARK)),
        Paragraph(f"<b><font color='{profit_color.hexval()}'>£{net:,.0f}</font></b>",
                  S("Normal", fontSize=13, alignment=TA_RIGHT))
    ]], colWidths=["70%", "30%"])
    net_tbl.setStyle(TableStyle([
        ("BOX",        (0,0), (-1,-1), 1.5, BRAND),
        ("BACKGROUND", (0,0), (-1,-1), BRAND_LT),
        ("TOPPADDING",    (0,0), (-1,-1), 10),
        ("BOTTOMPADDING", (0,0), (-1,-1), 10),
        ("LEFTPADDING",   (0,0), (0,-1), 12),
        ("RIGHTPADDING",  (-1,0), (-1,-1), 12),
    ]))
    story.append(net_tbl)
    story.append(Spacer(1, 8*mm))

    # Notes
    story.append(Paragraph("<b>Notes to the Financial Statement</b>",
                           S("Normal", fontSize=10, textColor=BRAND, spaceAfter=3)))
    story.append(Paragraph(notes_text,
                           S("Normal", fontSize=8, textColor=DARK, leading=13)))
    story.append(Spacer(1, 8*mm))

    story.append(HRFlowable(width="100%", thickness=0.5, color=BORDER))
    story.append(Paragraph(
        f"Prepared by Finance Department &nbsp;|&nbsp; {company} &nbsp;|&nbsp; "
        "For internal use — not for external distribution",
        S("Normal", fontSize=7, textColor=MUTED, alignment=TA_CENTER)
    ))

    doc.build(story)
    print(f"  ✓ {path.name}")


INCOME_BASE = [
    ("Platform Subscription Revenue",      485_000),
    ("Professional Services",              120_000),
    ("Training & Certification",            38_000),
    ("Marketplace Add-ons",                 22_500),
]
INCOME_CAND = [
    ("Platform Subscription Revenue",      512_000),   # growth
    ("Professional Services",              138_000),   # growth
    ("Training & Certification",            41_000),
    ("Marketplace Add-ons",                 31_200),   # growth
    ("Partnership Revenue",                 18_000),   # new line
]
EXPENSES_BASE = [
    ("Cloud Infrastructure (AWS/GCP)",      98_000),
    ("Engineering & Development Salaries", 210_000),
    ("Sales & Marketing",                   75_000),
    ("General & Administrative",            42_000),
    ("Research & Development",              55_000),
    ("Legal & Compliance",                  18_000),
]
EXPENSES_CAND = [
    ("Cloud Infrastructure (AWS/GCP)",     112_000),  # up — more usage
    ("Engineering & Development Salaries", 228_000),  # headcount increase
    ("Sales & Marketing",                   88_000),  # campaign spend
    ("General & Administrative",            44_500),
    ("Research & Development",              67_000),  # AI R&D investment
    ("Legal & Compliance",                  21_000),
    ("Acquisition-related Costs",           35_000),  # new
]
NOTES_BASE = (
    "1. Revenue Recognition: Subscription revenue is recognised on a straight-line basis "
    "over the contract term in accordance with IFRS 15.\n\n"
    "2. Infrastructure costs reflect usage-based billing from cloud providers for Q1 FY2025. "
    "Significant one-off workload migration costs of £12,000 were incurred in January.\n\n"
    "3. All figures are unaudited and subject to adjustment pending external audit completion "
    "scheduled for 30 September 2025."
)
NOTES_CAND = (
    "1. Revenue Recognition: Subscription revenue is recognised on a straight-line basis "
    "over the contract term in accordance with IFRS 15.\n\n"
    "2. Infrastructure costs reflect increased AI workload demands driven by the DocuProof "
    "and Visual Detector agent rollout in Q2 FY2026. A capacity reservation agreement "
    "was signed with AWS in April 2026.\n\n"
    "3. Acquisition-related costs relate to the preliminary due-diligence for a potential "
    "acquisition of a European test data management company.\n\n"
    "4. All figures are unaudited and subject to adjustment pending external audit completion "
    "scheduled for 30 September 2026."
)


# ═══════════════════════════════════════════════════════════════════════════════
# TYPE 4 — CLINICAL / HEALTHCARE SUMMARY
# ═══════════════════════════════════════════════════════════════════════════════

def build_clinical(path: Path, *, report_date, patient_id, visit_id,
                   vitals, medications, lab_results, assessment, plan):
    doc = SimpleDocTemplate(str(path), pagesize=A4,
                            topMargin=18*mm, bottomMargin=18*mm,
                            leftMargin=20*mm, rightMargin=20*mm)
    story = []

    # Header
    hdr_color = colors.HexColor("#0F766E")   # teal
    hdr_lt    = colors.HexColor("#F0FDFA")
    hdr_dark  = colors.HexColor("#134E4A")

    story.append(Paragraph("Clinical Visit Summary",
                           S("Title", fontSize=18, textColor=hdr_color, spaceAfter=2)))
    story.append(Paragraph(
        f"Report Date: <b>{report_date}</b> &nbsp;|&nbsp; "
        f"Patient ID: <b>{patient_id}</b> &nbsp;|&nbsp; "
        f"Visit ID: <b>{visit_id}</b>",
        S("Normal", fontSize=9, textColor=MUTED, spaceAfter=4)
    ))
    story.append(HRFlowable(width="100%", thickness=1.5, color=hdr_color))
    story.append(Spacer(1, 5*mm))

    def section(title):
        story.append(Spacer(1, 4*mm))
        story.append(Paragraph(f"<b>{title}</b>",
                               S("Normal", fontSize=10, textColor=hdr_color, spaceAfter=3)))

    # Patient demographics (static — should never differ)
    section("Patient Demographics")
    demo = Table([
        ["Name:", "John Edward Smith",   "DOB:", "14 March 1978"],
        ["Gender:", "Male",              "NHS No:", "485 777 3456"],
        ["GP Practice:", "Greenfield Surgery", "Consultant:", "Dr. A. Patel, FRCP"],
    ], colWidths=["15%","35%","15%","35%"])
    demo.setStyle(TableStyle([
        ("FONTNAME",  (0,0), (0,-1), "Helvetica-Bold"),
        ("FONTNAME",  (2,0), (2,-1), "Helvetica-Bold"),
        ("FONTSIZE",  (0,0), (-1,-1), 9),
        ("BACKGROUND",(0,0), (-1,-1), hdr_lt),
        ("BOX",       (0,0), (-1,-1), 0.5, BORDER),
        ("INNERGRID", (0,0), (-1,-1), 0.3, BORDER),
        ("TOPPADDING",    (0,0), (-1,-1), 5),
        ("BOTTOMPADDING", (0,0), (-1,-1), 5),
        ("LEFTPADDING",   (0,0), (0,-1), 8),
    ]))
    story.append(demo)

    # Vitals
    section("Vital Signs")
    vitals_hdr = [["Measurement", "Value", "Unit", "Reference Range", "Flag"]]
    vitals_rows = []
    for v in vitals:
        flag_color = DANGER if v.get("flag") else SUCCESS
        flag_txt   = v.get("flag", "Normal")
        vitals_rows.append([
            v["name"], v["value"], v["unit"], v["ref"],
            Paragraph(f"<font color='{flag_color.hexval()}'><b>{flag_txt}</b></font>",
                      S("Normal", fontSize=8, alignment=TA_CENTER))
        ])
    v_tbl = Table(vitals_hdr + vitals_rows,
                  colWidths=["30%","15%","10%","30%","12%"])
    v_tbl.setStyle(TableStyle([
        ("BACKGROUND",    (0,0), (-1,0), hdr_dark),
        ("TEXTCOLOR",     (0,0), (-1,0), colors.white),
        ("FONTNAME",      (0,0), (-1,0), "Helvetica-Bold"),
        ("FONTSIZE",      (0,0), (-1,-1), 8),
        ("ROWBACKGROUNDS",(0,1), (-1,-1), [colors.white, hdr_lt]),
        ("GRID",          (0,0), (-1,-1), 0.3, BORDER),
        ("TOPPADDING",    (0,0), (-1,-1), 4),
        ("BOTTOMPADDING", (0,0), (-1,-1), 4),
        ("LEFTPADDING",   (0,0), (0,-1), 6),
        ("ALIGN",         (1,0), (2,-1), "CENTER"),
    ]))
    story.append(v_tbl)

    # Medications
    section("Current Medications")
    med_hdr = [["Medication", "Dose", "Frequency", "Route", "Prescriber"]]
    med_rows = [[m["name"], m["dose"], m["freq"], m["route"], m["prescriber"]]
                for m in medications]
    m_tbl = Table(med_hdr + med_rows,
                  colWidths=["28%","15%","18%","12%","25%"])
    m_tbl.setStyle(TableStyle([
        ("BACKGROUND",    (0,0), (-1,0), hdr_dark),
        ("TEXTCOLOR",     (0,0), (-1,0), colors.white),
        ("FONTNAME",      (0,0), (-1,0), "Helvetica-Bold"),
        ("FONTSIZE",      (0,0), (-1,-1), 8),
        ("ROWBACKGROUNDS",(0,1), (-1,-1), [colors.white, hdr_lt]),
        ("GRID",          (0,0), (-1,-1), 0.3, BORDER),
        ("TOPPADDING",    (0,0), (-1,-1), 4),
        ("BOTTOMPADDING", (0,0), (-1,-1), 4),
        ("LEFTPADDING",   (0,0), (0,-1), 6),
    ]))
    story.append(m_tbl)

    # Lab results
    section("Laboratory Results")
    lab_hdr = [["Test", "Result", "Units", "Normal Range", "Status"]]
    lab_rows = []
    for l in lab_results:
        s_color = DANGER if l["status"] == "Abnormal" else \
                  WARNING if l["status"] == "Borderline" else SUCCESS
        lab_rows.append([
            l["test"], l["result"], l["units"], l["range"],
            Paragraph(f"<font color='{s_color.hexval()}'><b>{l['status']}</b></font>",
                      S("Normal", fontSize=8, alignment=TA_CENTER))
        ])
    l_tbl = Table(lab_hdr + lab_rows,
                  colWidths=["30%","14%","14%","26%","14%"])
    l_tbl.setStyle(TableStyle([
        ("BACKGROUND",    (0,0), (-1,0), hdr_dark),
        ("TEXTCOLOR",     (0,0), (-1,0), colors.white),
        ("FONTNAME",      (0,0), (-1,0), "Helvetica-Bold"),
        ("FONTSIZE",      (0,0), (-1,-1), 8),
        ("ROWBACKGROUNDS",(0,1), (-1,-1), [colors.white, hdr_lt]),
        ("GRID",          (0,0), (-1,-1), 0.3, BORDER),
        ("TOPPADDING",    (0,0), (-1,-1), 4),
        ("BOTTOMPADDING", (0,0), (-1,-1), 4),
        ("LEFTPADDING",   (0,0), (0,-1), 6),
        ("ALIGN",         (1,0), (2,-1), "CENTER"),
    ]))
    story.append(l_tbl)

    # Assessment & Plan
    section("Clinical Assessment")
    story.append(Paragraph(assessment,
                           S("Normal", fontSize=9, textColor=DARK, leading=14)))
    section("Management Plan")
    for item in plan:
        story.append(Paragraph(f"• {item}",
                               S("Normal", fontSize=9, textColor=DARK,
                                 leftIndent=10, leading=14)))

    story.append(Spacer(1, 8*mm))
    story.append(HRFlowable(width="100%", thickness=0.5, color=BORDER))
    story.append(Spacer(1, 3*mm))
    story.append(Paragraph(
        "CONFIDENTIAL — This document contains protected health information. "
        "Unauthorised disclosure is prohibited. | ZensaHealth EHR System v4.2",
        S("Normal", fontSize=7, textColor=MUTED, alignment=TA_CENTER)
    ))

    doc.build(story)
    print(f"  ✓ {path.name}")


VITALS_BASE = [
    {"name":"Blood Pressure (Systolic)",  "value":"142","unit":"mmHg","ref":"90–120","flag":"High"},
    {"name":"Blood Pressure (Diastolic)", "value":"88", "unit":"mmHg","ref":"60–80", "flag":"High"},
    {"name":"Heart Rate",                 "value":"76", "unit":"bpm", "ref":"60–100","flag":None},
    {"name":"Respiratory Rate",           "value":"16", "unit":"/min","ref":"12–20", "flag":None},
    {"name":"SpO2",                       "value":"98", "unit":"%",   "ref":"95–100","flag":None},
    {"name":"Temperature",                "value":"36.7","unit":"°C", "ref":"36.1–37.2","flag":None},
    {"name":"BMI",                        "value":"27.4","unit":"kg/m²","ref":"18.5–24.9","flag":"High"},
]
VITALS_CAND = [
    {"name":"Blood Pressure (Systolic)",  "value":"136","unit":"mmHg","ref":"90–120","flag":"High"},
    {"name":"Blood Pressure (Diastolic)", "value":"84", "unit":"mmHg","ref":"60–80", "flag":"High"},
    {"name":"Heart Rate",                 "value":"72", "unit":"bpm", "ref":"60–100","flag":None},
    {"name":"Respiratory Rate",           "value":"15", "unit":"/min","ref":"12–20", "flag":None},
    {"name":"SpO2",                       "value":"99", "unit":"%",   "ref":"95–100","flag":None},
    {"name":"Temperature",                "value":"36.5","unit":"°C", "ref":"36.1–37.2","flag":None},
    {"name":"BMI",                        "value":"26.9","unit":"kg/m²","ref":"18.5–24.9","flag":"High"},
    {"name":"Blood Glucose (Fasting)",    "value":"5.8","unit":"mmol/L","ref":"3.9–5.5","flag":"Borderline"},  # new
]
MEDS_BASE = [
    {"name":"Amlodipine 5mg",         "dose":"5mg",   "freq":"Once daily",  "route":"Oral","prescriber":"Dr. A. Patel"},
    {"name":"Ramipril 10mg",          "dose":"10mg",  "freq":"Once daily",  "route":"Oral","prescriber":"Dr. A. Patel"},
    {"name":"Atorvastatin 20mg",      "dose":"20mg",  "freq":"At night",    "route":"Oral","prescriber":"Dr. A. Patel"},
    {"name":"Aspirin 75mg",           "dose":"75mg",  "freq":"Once daily",  "route":"Oral","prescriber":"Dr. A. Patel"},
]
MEDS_CAND = [
    {"name":"Amlodipine 5mg",         "dose":"5mg",   "freq":"Once daily",  "route":"Oral","prescriber":"Dr. A. Patel"},
    {"name":"Ramipril 10mg",          "dose":"10mg",  "freq":"Once daily",  "route":"Oral","prescriber":"Dr. A. Patel"},
    {"name":"Atorvastatin 40mg",      "dose":"40mg",  "freq":"At night",    "route":"Oral","prescriber":"Dr. A. Patel"},  # dose increase
    {"name":"Aspirin 75mg",           "dose":"75mg",  "freq":"Once daily",  "route":"Oral","prescriber":"Dr. A. Patel"},
    {"name":"Metformin 500mg",        "dose":"500mg", "freq":"Twice daily", "route":"Oral","prescriber":"Dr. A. Patel"},  # new — pre-diabetes
]
LABS_BASE = [
    {"test":"HbA1c",                    "result":"42",   "units":"mmol/mol","range":"<48",      "status":"Normal"},
    {"test":"Total Cholesterol",        "result":"5.8",  "units":"mmol/L",  "range":"<5.0",     "status":"Abnormal"},
    {"test":"LDL Cholesterol",          "result":"3.6",  "units":"mmol/L",  "range":"<3.0",     "status":"Abnormal"},
    {"test":"HDL Cholesterol",          "result":"1.2",  "units":"mmol/L",  "range":">1.0",     "status":"Normal"},
    {"test":"Serum Creatinine",         "result":"88",   "units":"µmol/L",  "range":"62–106",   "status":"Normal"},
    {"test":"eGFR",                     "result":"74",   "units":"mL/min",  "range":">60",      "status":"Normal"},
    {"test":"Potassium",                "result":"4.2",  "units":"mmol/L",  "range":"3.5–5.0",  "status":"Normal"},
]
LABS_CAND = [
    {"test":"HbA1c",                    "result":"46",   "units":"mmol/mol","range":"<48",      "status":"Borderline"},  # worsened
    {"test":"Total Cholesterol",        "result":"5.2",  "units":"mmol/L",  "range":"<5.0",     "status":"Abnormal"},    # improved
    {"test":"LDL Cholesterol",          "result":"3.1",  "units":"mmol/L",  "range":"<3.0",     "status":"Abnormal"},    # improved
    {"test":"HDL Cholesterol",          "result":"1.3",  "units":"mmol/L",  "range":">1.0",     "status":"Normal"},
    {"test":"Serum Creatinine",         "result":"91",   "units":"µmol/L",  "range":"62–106",   "status":"Normal"},
    {"test":"eGFR",                     "result":"72",   "units":"mL/min",  "range":">60",      "status":"Normal"},
    {"test":"Potassium",                "result":"4.1",  "units":"mmol/L",  "range":"3.5–5.0",  "status":"Normal"},
    {"test":"Fasting Glucose",          "result":"5.8",  "units":"mmol/L",  "range":"3.9–5.5",  "status":"Borderline"},  # new
]
ASSESSMENT_BASE = (
    "Patient presents with well-controlled hypertension on current dual therapy. "
    "Lipid profile remains above target despite statin therapy — consider dose review. "
    "No evidence of end-organ damage. Lifestyle counselling provided regarding sodium "
    "restriction and physical activity. BMI elevated; dietary referral discussed."
)
ASSESSMENT_CAND = (
    "Patient presents with improving hypertension — systolic trending down from 142 to 136 mmHg "
    "over three months. Borderline glycaemia identified on fasting screen (HbA1c 46 mmol/mol, "
    "fasting glucose 5.8 mmol/L); pre-diabetes counselling provided. Statin dose increased "
    "to atorvastatin 40mg in response to persistent LDL elevation. Metformin commenced for "
    "pre-diabetic risk reduction. BMI slightly improved following dietary changes."
)
PLAN_BASE = [
    "Continue Amlodipine 5mg + Ramipril 10mg for hypertension management",
    "Continue Atorvastatin 20mg; review lipid profile in 3 months",
    "Continue Aspirin 75mg for cardiovascular prophylaxis",
    "Dietary and lifestyle advice given — low sodium, Mediterranean-style diet",
    "Refer to community dietician for BMI management support",
    "Review appointment in 3 months; repeat FBC, U&E, LFTs, and fasting lipids",
]
PLAN_CAND = [
    "Continue Amlodipine 5mg + Ramipril 10mg for hypertension — target <130/80 mmHg",
    "Atorvastatin increased to 40mg; recheck lipid profile in 6 weeks",
    "Continue Aspirin 75mg for cardiovascular prophylaxis",
    "Metformin 500mg twice daily commenced for pre-diabetes risk reduction",
    "HbA1c and fasting glucose to be rechecked in 3 months",
    "Refer to DESMOND pre-diabetes structured education programme",
    "Dietary and lifestyle advice reinforced — low-GI diet, 150 min exercise/week",
    "Review appointment in 3 months; repeat FBC, U&E, LFTs, fasting glucose, HbA1c, lipids",
]


# ═══════════════════════════════════════════════════════════════════════════════
# MAIN
# ═══════════════════════════════════════════════════════════════════════════════

if __name__ == "__main__":
    print("\n📄 Generating DocuProof sample PDFs...\n")

    print("1️⃣  Monthly Invoice")
    build_invoice(OUT / "invoice_baseline.pdf",
        inv_no="INV-2025-001", inv_date="01 January 2025", due_date="31 January 2025",
        items=INVOICE_ITEMS_BASE,
        note="Early payment discount of 2% applies if settled within 7 days.")
    build_invoice(OUT / "invoice_candidate.pdf",
        inv_no="INV-2026-042", inv_date="08 June 2026", due_date="08 July 2026",
        items=INVOICE_ITEMS_CAND,
        note="New Perf-Xi Load Testing Add-on included from this billing cycle.")

    print("\n2️⃣  Test Execution Report")
    build_test_report(OUT / "test_report_baseline.pdf",
        run_id="RUN-20250101-001", run_date="01 Jan 2025", environment="Staging (EU-WEST-1)",
        suite_results=SUITES_BASE, defect_summary=DEFECTS_BASE, exec_time="14m 32s")
    build_test_report(OUT / "test_report_candidate.pdf",
        run_id="RUN-20260608-042", run_date="08 Jun 2026", environment="Staging (EU-WEST-1)",
        suite_results=SUITES_CAND, defect_summary=DEFECTS_CAND, exec_time="18m 07s")

    print("\n3️⃣  Financial Statement")
    build_financial(OUT / "financial_baseline.pdf",
        period="Q1 FY2025 (Jan–Mar 2025)", prepared_date="15 April 2025",
        company="ZensaCorp Ltd. — Financial Statements",
        income_items=INCOME_BASE, expense_items=EXPENSES_BASE, notes_text=NOTES_BASE)
    build_financial(OUT / "financial_candidate.pdf",
        period="Q2 FY2026 (Apr–Jun 2026)", prepared_date="08 June 2026",
        company="ZensaCorp Ltd. — Financial Statements",
        income_items=INCOME_CAND, expense_items=EXPENSES_CAND, notes_text=NOTES_CAND)

    print("\n4️⃣  Clinical Healthcare Summary")
    build_clinical(OUT / "clinical_baseline.pdf",
        report_date="12 February 2025", patient_id="PT-00847261", visit_id="VST-2025-0214",
        vitals=VITALS_BASE, medications=MEDS_BASE, lab_results=LABS_BASE,
        assessment=ASSESSMENT_BASE, plan=PLAN_BASE)
    build_clinical(OUT / "clinical_candidate.pdf",
        report_date="08 June 2026", patient_id="PT-00847261", visit_id="VST-2026-0608",
        vitals=VITALS_CAND, medications=MEDS_CAND, lab_results=LABS_CAND,
        assessment=ASSESSMENT_CAND, plan=PLAN_CAND)

    print(f"\n✅ 8 PDFs generated in: {OUT.resolve()}\n")
    print("  Pairs:")
    print("  • invoice_baseline.pdf       ↔  invoice_candidate.pdf")
    print("  • test_report_baseline.pdf   ↔  test_report_candidate.pdf")
    print("  • financial_baseline.pdf     ↔  financial_candidate.pdf")
    print("  • clinical_baseline.pdf      ↔  clinical_candidate.pdf")
