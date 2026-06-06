"""
Generates ZenseAI_QI_PreRequisite_Questionnaire.docx
Generic version — applicable to Web / Mobile / API projects across BFSI, MCS, TMT verticals.
Run: python3 docs/_gen_chc_doc.py
"""
from docx import Document
from docx.shared import Pt, Cm, RGBColor, Inches
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.enum.table import WD_TABLE_ALIGNMENT, WD_ALIGN_VERTICAL
from docx.oxml.ns import qn
from docx.oxml import OxmlElement
import copy, os

OUT = os.path.join(os.path.dirname(__file__), "ZenseAI_QI_PreRequisite_Questionnaire.docx")

# ── Colours ──────────────────────────────────────────────────────────────────
NAVY    = RGBColor(0x0F, 0x2D, 0x5E)
BLUE    = RGBColor(0x1A, 0x52, 0x96)
WHITE   = RGBColor(0xFF, 0xFF, 0xFF)
LTBLUE  = RGBColor(0xEE, 0xF4, 0xFB)
YELLOW  = RGBColor(0xFF, 0xFB, 0xE6)
ROW_ODD = RGBColor(0xF5, 0xF8, 0xFC)
ROW_EVN = RGBColor(0xFF, 0xFF, 0xFF)
RED_BG  = RGBColor(0xFE, 0xE2, 0xE2)
RED_FG  = RGBColor(0xB9, 0x1C, 0x1C)

# ── Helpers ───────────────────────────────────────────────────────────────────
def set_cell_bg(cell, rgb: RGBColor):
    tc = cell._tc
    tcPr = tc.get_or_add_tcPr()
    shd = OxmlElement("w:shd")
    shd.set(qn("w:val"), "clear")
    shd.set(qn("w:color"), "auto")
    shd.set(qn("w:fill"), f"{rgb[0]:02X}{rgb[1]:02X}{rgb[2]:02X}")
    tcPr.append(shd)

def set_cell_border(cell, top=None, bottom=None, left=None, right=None):
    tc = cell._tc
    tcPr = tc.get_or_add_tcPr()
    tcBorders = OxmlElement("w:tcBorders")
    for side, val in [("top", top), ("bottom", bottom), ("left", left), ("right", right)]:
        if val:
            el = OxmlElement(f"w:{side}")
            el.set(qn("w:val"), val.get("val", "single"))
            el.set(qn("w:sz"), str(val.get("sz", 4)))
            el.set(qn("w:color"), val.get("color", "auto"))
            tcBorders.append(el)
    tcPr.append(tcBorders)

def border_val(color="D0D9E8", sz=4):
    return {"val": "single", "sz": sz, "color": color}

def set_col_width(table, col_idx, width_cm):
    for row in table.rows:
        row.cells[col_idx].width = Cm(width_cm)

def add_run(para, text, bold=False, italic=False, size=11, color=None, font="Calibri"):
    run = para.add_run(text)
    run.bold = bold
    run.italic = italic
    run.font.name = font
    run.font.size = Pt(size)
    if color:
        run.font.color.rgb = color
    return run

def heading2(doc, text):
    p = doc.add_paragraph()
    p.paragraph_format.space_before = Pt(18)
    p.paragraph_format.space_after  = Pt(6)
    run = p.add_run(text)
    run.bold = True
    run.font.name = "Calibri"
    run.font.size = Pt(15)
    run.font.color.rgb = NAVY
    # bottom border
    pPr = p._p.get_or_add_pPr()
    pBdr = OxmlElement("w:pBdr")
    bottom = OxmlElement("w:bottom")
    bottom.set(qn("w:val"), "single")
    bottom.set(qn("w:sz"), "12")
    bottom.set(qn("w:color"), "0F2D5E")
    pBdr.append(bottom)
    pPr.append(pBdr)
    return p

def heading3(doc, text):
    p = doc.add_paragraph()
    p.paragraph_format.space_before = Pt(12)
    p.paragraph_format.space_after  = Pt(4)
    run = p.add_run(text)
    run.bold = True
    run.font.name = "Calibri"
    run.font.size = Pt(12)
    run.font.color.rgb = BLUE
    return p

def add_para(doc, text, size=10.5, bold=False, italic=False, color=None, space_before=0, space_after=4):
    p = doc.add_paragraph()
    p.paragraph_format.space_before = Pt(space_before)
    p.paragraph_format.space_after  = Pt(space_after)
    add_run(p, text, bold=bold, italic=italic, size=size, color=color)
    return p

def add_bullet(doc, text, size=10.5):
    p = doc.add_paragraph(style="List Bullet")
    p.paragraph_format.space_before = Pt(1)
    p.paragraph_format.space_after  = Pt(1)
    add_run(p, text, size=size)
    return p

def page_break(doc):
    p = doc.add_paragraph()
    run = p.add_run()
    run.add_break(docx_break_type())

def docx_break_type():
    from docx.oxml.ns import qn as _qn
    from docx.oxml import OxmlElement as _OE
    brk = _OE("w:br")
    brk.set(_qn("w:type"), "page")
    return brk  # we'll insert manually below

def insert_page_break(doc):
    from docx.oxml.ns import qn as _qn
    from docx.oxml import OxmlElement as _OE
    p = doc.add_paragraph()
    run = p.add_run()
    br = _OE("w:br")
    br.set(_qn("w:type"), "page")
    run._r.append(br)

# ── Question table builder ────────────────────────────────────────────────────
def add_question_table(doc, rows):
    """
    rows = list of (num, question, why, priority)
    priority: "H" | "M" | "" 
    """
    WIDTHS = [1.0, 8.2, 4.5, 3.0]   # cm
    tbl = doc.add_table(rows=1, cols=4)
    tbl.alignment = WD_TABLE_ALIGNMENT.LEFT
    tbl.style = "Table Grid"

    # Header
    hdr = tbl.rows[0].cells
    headers = ["#", "Question", "Why we ask", "Customer Response"]
    for i, (cell, htext) in enumerate(zip(hdr, headers)):
        set_cell_bg(cell, NAVY)
        p = cell.paragraphs[0]
        p.alignment = WD_ALIGN_PARAGRAPH.LEFT
        add_run(p, htext, bold=True, size=10, color=WHITE)

    # Data rows
    for idx, (num, question, why, priority) in enumerate(rows):
        tr = tbl.add_row()
        cells = tr.cells
        bg = ROW_ODD if idx % 2 == 0 else ROW_EVN

        # #
        set_cell_bg(cells[0], bg)
        p0 = cells[0].paragraphs[0]
        p0.alignment = WD_ALIGN_PARAGRAPH.CENTER
        add_run(p0, num, bold=True, size=10, color=BLUE)

        # Question
        set_cell_bg(cells[1], bg)
        p1 = cells[1].paragraphs[0]
        add_run(p1, question, size=10.5)
        if priority == "H":
            p1.add_run("  ")
            badge_run = p1.add_run("● HIGH PRIORITY")
            badge_run.bold = True
            badge_run.font.size = Pt(8)
            badge_run.font.color.rgb = RED_FG

        # Why
        set_cell_bg(cells[2], bg)
        p2 = cells[2].paragraphs[0]
        add_run(p2, why, size=9.5, italic=True, color=RGBColor(0x55,0x55,0x55))

        # Response
        set_cell_bg(cells[3], YELLOW)
        p3 = cells[3].paragraphs[0]
        add_run(p3, "Response here", size=9, italic=True, color=RGBColor(0xAA,0xAA,0xAA))

        # borders
        for c in cells:
            for side in ["top","bottom","left","right"]:
                set_cell_border(c, **{side: border_val()})

    # Column widths
    for row in tbl.rows:
        for i, w in enumerate(WIDTHS):
            row.cells[i].width = Cm(w)

    doc.add_paragraph()  # spacing after table

# ── Checklist table builder ───────────────────────────────────────────────────
def add_checklist_table(doc, rows):
    """rows = list of (item_text, owner)"""
    tbl = doc.add_table(rows=1, cols=4)
    tbl.alignment = WD_TABLE_ALIGNMENT.LEFT
    tbl.style = "Table Grid"

    hdr = tbl.rows[0].cells
    for cell, h in zip(hdr, ["✓", "Checklist Item", "Owner", "Status"]):
        set_cell_bg(cell, BLUE)
        p = cell.paragraphs[0]
        add_run(p, h, bold=True, size=10, color=WHITE)

    for idx, (item, owner) in enumerate(rows):
        tr = tbl.add_row()
        cells = tr.cells
        bg = ROW_ODD if idx % 2 == 0 else ROW_EVN

        set_cell_bg(cells[0], bg)
        cells[0].paragraphs[0].alignment = WD_ALIGN_PARAGRAPH.CENTER
        add_run(cells[0].paragraphs[0], "☐", size=12)

        set_cell_bg(cells[1], bg)
        add_run(cells[1].paragraphs[0], item, size=10.5)

        set_cell_bg(cells[2], bg)
        add_run(cells[2].paragraphs[0], owner, size=10.5)

        set_cell_bg(cells[3], YELLOW)
        add_run(cells[3].paragraphs[0], "Pending", size=9, italic=True,
                color=RGBColor(0xAA,0xAA,0xAA))

        for c in cells:
            for side in ["top","bottom","left","right"]:
                set_cell_border(c, **{side: border_val()})

    for row in tbl.rows:
        for i, w in zip(range(4), [0.7, 10.0, 2.0, 2.0]):
            row.cells[i].width = Cm(w)

    doc.add_paragraph()


# ═════════════════════════════════════════════════════════════════════════════
# BUILD DOCUMENT
# ═════════════════════════════════════════════════════════════════════════════
doc = Document()

# Page margins
for section in doc.sections:
    section.page_height = Cm(29.7)
    section.page_width  = Cm(21.0)
    section.left_margin   = Cm(2.54)
    section.right_margin  = Cm(2.54)
    section.top_margin    = Cm(2.54)
    section.bottom_margin = Cm(2.54)

# ── COVER PAGE ────────────────────────────────────────────────────────────────
cover_tbl = doc.add_table(rows=1, cols=1)
cover_tbl.style = "Table Grid"
cover_cell = cover_tbl.rows[0].cells[0]
set_cell_bg(cover_cell, NAVY)
cover_cell.width = Cm(16)

def cover_line(text, size, bold=False, color=WHITE, italic=False, space_after=4):
    p = cover_cell.add_paragraph()
    p.paragraph_format.space_before = Pt(0)
    p.paragraph_format.space_after  = Pt(space_after)
    add_run(p, text, bold=bold, size=size, color=color, italic=italic)
    return p

cover_cell.paragraphs[0]._p.getparent().remove(cover_cell.paragraphs[0]._p)

cover_line("ZenseAI · QI Platform", 12, bold=True,
           color=RGBColor(0x7E, 0xCF, 0xFF), space_after=6)
cover_line("Pre-Requisite Questionnaire &", 24, bold=True, space_after=0)
cover_line("Discovery Checklist", 24, bold=True, space_after=10)
cover_line("Customer: [Customer Name]  |  QE Transformation Engagement", 12,
           color=RGBColor(0xB8, 0xD4, 0xF0), space_after=6)
cover_line("Applicable to: Web  |  Mobile  |  API  |  BFSI  |  MCS  |  TMT", 11,
           color=RGBColor(0x7E, 0xCF, 0xFF), italic=True, space_after=20)

meta = [
    ("Prepared by",     "ZenseAI Delivery Team"),
    ("Document type",   "Pre-Sales / Pre-Engagement Questionnaire (Generic Template)"),
    ("Version",         "2.0 — Generic / Multi-Domain"),
    ("Date",            "June 2026"),
    ("Status",          "Pending Customer Response"),
]
for label, val in meta:
    p = cover_cell.add_paragraph()
    p.paragraph_format.space_before = Pt(1)
    p.paragraph_format.space_after  = Pt(1)
    add_run(p, f"{label}:  ", bold=True, size=10.5, color=RGBColor(0x7E, 0xCF, 0xFF))
    add_run(p, val, size=10.5, color=RGBColor(0xD0, 0xE4, 0xF7))

doc.add_paragraph()
insert_page_break(doc)

# ── PURPOSE BOX ──────────────────────────────────────────────────────────────
box_tbl = doc.add_table(rows=1, cols=1)
box_tbl.style = "Table Grid"
box_cell = box_tbl.rows[0].cells[0]
set_cell_bg(box_cell, LTBLUE)
set_cell_border(box_cell,
    left={"val": "single", "sz": 24, "color": "1A5296"},
    top=border_val("BDD1EA"), bottom=border_val("BDD1EA"), right=border_val("BDD1EA"))

box_cell.paragraphs[0]._p.getparent().remove(box_cell.paragraphs[0]._p)

p = box_cell.add_paragraph()
add_run(p, "Purpose of this document", bold=True, size=11, color=NAVY)

p2 = box_cell.add_paragraph()
add_run(p2, ("This questionnaire is a generic, reusable discovery template for ZenseAI.QI "
             "pre-engagement activities. It applies to any customer or industry vertical — "
             "Web, Mobile, API, or hybrid applications across BFSI, MCS, and TMT sectors. "
             "It aims to:"), size=10.5)

for bullet in [
    "Gather the inputs needed to produce a tailored, realistic baseline plan",
    "Validate assumptions made during the demo / initial discussions",
    "Define and scope the initial implementation areas across all four use cases",
    "Surface technology-stack, domain, and compliance constraints early",
    "Identify risks and dependencies before formal approval is sought",
]:
    bp = box_cell.add_paragraph()
    bp.paragraph_format.left_indent = Cm(0.5)
    add_run(bp, f"•  {bullet}", size=10.5)

np = box_cell.add_paragraph()
add_run(np, ("Note: Sections marked [BFSI], [MCS], or [TMT] are domain-specific. "
             "Skip questions that do not apply to the customer's vertical and application type."),
        size=10, italic=True, color=RGBColor(0x55,0x55,0x55))

doc.add_paragraph()

# ── TABLE OF CONTENTS ────────────────────────────────────────────────────────
heading2(doc, "Contents")
toc_items = [
    "1.   Organisation & Project Context",
    "2.   Application Landscape & Technology Stack  (Web / Mobile / API)",
    "3.   Industry Domain Context  (BFSI / MCS / TMT)",
    "4.   Current Test Tooling & Environment",
    "5.   Framework Migration (Existing Automation → Target Framework)",
    "6.   Use Case 1 — User Story Refinement with AI & GitHub Copilot",
    "7.   Use Case 2 — Test Case Generation",
    "8.   Use Case 3 — Test Automation  (Web / Mobile / API)",
    "9.   Use Case 4 — Performance Testing",
    "10.  ZenseAI.QI Platform Readiness",
    "11.  Governance, Compliance & Security",
    "12.  Stakeholders & Availability",
    "13.  Pre-Engagement Readiness Checklist",
    "14.  Next Steps",
]
for item in toc_items:
    p = doc.add_paragraph()
    p.paragraph_format.space_before = Pt(1)
    p.paragraph_format.space_after  = Pt(1)
    add_run(p, item, size=10.5)

insert_page_break(doc)

# ══════════════════════════════════════════════════════════════════════════════
# SECTION 1 — ORGANISATION & PROJECT CONTEXT
# ══════════════════════════════════════════════════════════════════════════════
heading2(doc, "1.   Organisation & Project Context")
add_para(doc, ("Understanding the broader programme context ensures the plan is aligned to "
               "delivery timelines, organisational priorities, and industry verticals."), size=10.5)

add_question_table(doc, [
    ("1.1", "What is the name of the customer organisation and the primary business unit / programme sponsoring this engagement?",
     "Identifies the correct stakeholder hierarchy and billing entity", "H"),
    ("1.2", "Which industry vertical best describes the customer?\n(a) BFSI — Banking, Financial Services & Insurance\n(b) MCS — Manufacturing, Consumer & Services\n(c) TMT — Telecom, Media & Technology\n(d) Other (please specify)",
     "Drives industry-specific question sections and domain KB configuration", "H"),
    ("1.3", "What is the primary application / product in scope? (e.g. customer portal, mobile banking app, core insurance platform, ERP module, streaming platform)",
     "Determines technology stack, selector strategy, and agent configuration", "H"),
    ("1.4", "What is the current version / release of the application? Are there planned major upgrades in the next 6 months?",
     "Version changes mid-engagement can invalidate automation baselines", ""),
    ("1.5", "How many distinct modules, portals, or micro-frontends are in scope? Please list them.",
     "Drives effort estimation for automation coverage and story refinement scope", ""),
    ("1.6", "What is the target delivery timeline / first milestone date?",
     "Shapes sprint planning and prioritisation of use cases", ""),
    ("1.7", "Has a formal approval / SOW been initiated, or is this still at pre-sales / discovery stage?",
     "Determines whether we proceed with a pilot or full-scale engagement plan", ""),
])

# ══════════════════════════════════════════════════════════════════════════════
# SECTION 2 — APPLICATION LANDSCAPE & TECHNOLOGY STACK
# ══════════════════════════════════════════════════════════════════════════════
heading2(doc, "2.   Application Landscape & Technology Stack")
add_para(doc, ("Understanding the application type(s) in scope is critical for selecting the right "
               "automation approach, framework, and ZenseAI.QI agent configuration."), size=10.5)

heading3(doc, "2a.  Application Type")
add_question_table(doc, [
    ("2.1", "What type(s) of application are in scope? (Select all that apply)\n(a) Web (browser-based)\n(b) Mobile — iOS\n(c) Mobile — Android\n(d) REST API / Microservices\n(e) GraphQL API\n(f) SOAP / WS-* web services\n(g) Desktop application\n(h) Batch / backend processing",
     "Determines which automation frameworks, agent generators, and test types apply", "H"),
    ("2.2", "For web applications: what front-end framework is in use? (e.g. React, Angular, Vue, Next.js, server-rendered MVC, legacy JSF/PCF)",
     "SPA frameworks need waitForLoadState / network-idle waits; legacy apps may use iframes or custom widgets", ""),
    ("2.3", "For mobile applications: is the app native, hybrid (Cordova/Ionic), React Native, Flutter, or a wrapped web view?",
     "Native apps use platform-specific locators; Flutter needs --enable-flutter-driver; RN has testID attributes", ""),
    ("2.4", "For APIs: is there an OpenAPI / Swagger spec, Postman collection, or WSDL available?",
     "API specs allow ZenseAI.QI to auto-generate contract tests and data-driven test cases", "H"),
    ("2.5", "What authentication mechanism does the application use? (e.g. OAuth 2.0 / OIDC, SAML SSO, API key, mTLS, Basic Auth, JWT, custom session cookie)",
     "Auth strategy determines how automation handles token refresh, session state, and MFA flows", "H"),
    ("2.6", "Is the application a monolith, SOA, or microservices architecture? Are there event-driven / async components (queues, webhooks)?",
     "Async patterns require polling or event-listening strategies in automation; impacts test stability", ""),
    ("2.7", "What are the key third-party / downstream integrations? (e.g. payment gateway, CRM, ERP, identity provider, data warehouse)",
     "Integrations may need stubs or mocks in lower environments to avoid side-effects during test runs", ""),
])

heading3(doc, "2b.  Mobile-Specific (complete if mobile is in scope)")
add_question_table(doc, [
    ("2.8", "Which mobile OS versions must be supported? (iOS 16+, Android 12+, etc.)",
     "OS version matrix determines device farm configuration and Appium driver compatibility", ""),
    ("2.9", "What is the preferred mobile automation framework? (Appium, XCUITest, Espresso, Detox, Maestro)",
     "Framework choice affects script language, cloud device lab compatibility, and ZenseAI.QI generator selection", "H"),
    ("2.10", "Is a real-device farm required (BrowserStack App Automate, AWS Device Farm, Sauce Labs) or are simulators/emulators acceptable for CI?",
     "Real-device testing adds cost and provisioning lead time but catches device-specific rendering issues", ""),
    ("2.11", "Are push notifications, biometric auth (Face ID / fingerprint), or camera functionality part of the test scope?",
     "Platform APIs for these features require specialised Appium capabilities and test data setup", ""),
])

heading3(doc, "2c.  API-Specific (complete if API testing is in scope)")
add_question_table(doc, [
    ("2.12", "Are API test cases expected to be data-driven? If yes, is there an existing dataset or must it be generated?",
     "Data-driven API tests multiply coverage significantly; dataset generation is a separate effort item", ""),
    ("2.13", "Is API contract testing (consumer-driven, e.g. Pact) a requirement in addition to functional API testing?",
     "Contract testing prevents breaking changes in microservices; requires CI integration on both sides", ""),
    ("2.14", "Are there rate limits, quota policies, or circuit breakers on APIs that test scripts must respect?",
     "Hitting rate limits during test runs can cause false failures and impact shared environments", ""),
])

insert_page_break(doc)

# ══════════════════════════════════════════════════════════════════════════════
# SECTION 3 — INDUSTRY DOMAIN CONTEXT
# ══════════════════════════════════════════════════════════════════════════════
heading2(doc, "3.   Industry Domain Context  (BFSI / MCS / TMT)")
add_para(doc, ("Answer the sub-section relevant to the customer's vertical. "
               "Skip sections that do not apply."), size=10.5, italic=True)

heading3(doc, "3a.  BFSI — Banking, Financial Services & Insurance")
add_question_table(doc, [
    ("3.1", "[BFSI] Which sub-domain(s) are in scope?\n(a) Retail / Corporate Banking\n(b) Insurance (P&C, Life, Health)\n(c) Payments & Cards\n(d) Wealth Management / Asset Management\n(e) Lending / Mortgages\n(f) Capital Markets / Trading",
     "Each sub-domain has distinct regulatory requirements, test data complexity, and transaction patterns", "H"),
    ("3.2", "[BFSI] Is the application built on a packaged platform (e.g. Guidewire, Temenos, FIS, Finastra, Murex, Avaloq, Salesforce FS Cloud)?",
     "Packaged platforms have vendor-specific selector strategies; ZenseAI.QI has pre-built domain packs for major vendors", "H"),
    ("3.3", "[BFSI] Which regulatory / compliance frameworks apply? (e.g. PCI-DSS, GDPR, FCA, PRA, Basel III, DORA, SOX, MAS TRM)",
     "Compliance constraints affect test data masking, audit trails, and security test coverage requirements", "H"),
    ("3.4", "[BFSI] Are end-of-day / batch processes, interest calculations, or settlement cycles part of the test scope?",
     "Batch and settlement testing requires scheduled execution and financial-precision assertion strategies", ""),
    ("3.5", "[BFSI] Is there a requirement for security / pen-testing of financial APIs or portals as part of this engagement?",
     "ZenseAI.QI Secure-Xi can generate OWASP-aligned security test cases; scope must be agreed with CISO", ""),
])

heading3(doc, "3b.  MCS — Manufacturing, Consumer & Services")
add_question_table(doc, [
    ("3.6", "[MCS] Which sub-domain(s) are in scope?\n(a) ERP / Supply Chain (SAP, Oracle, D365)\n(b) Manufacturing Execution Systems (MES)\n(c) Retail / e-Commerce\n(d) Field Service Management\n(e) HR / Workforce Management\n(f) Logistics & Warehouse Management",
     "ERP platforms have complex UI patterns; e-Commerce needs checkout/payment flow coverage", "H"),
    ("3.7", "[MCS] Is the application a COTS / packaged ERP (SAP, Oracle, D365) or a bespoke build?",
     "Packaged ERP automation requires specialised locator strategies (SAP GUI scripting, Selenium4SAP, etc.)", "H"),
    ("3.8", "[MCS] Are there high-volume data migration or ETL testing requirements?",
     "Data migration testing is a distinct workstream requiring data reconciliation tooling beyond ZenseAI.QI core agents", ""),
    ("3.9", "[MCS] Are IoT device integrations or real-time telemetry feeds part of the application scope?",
     "IoT integrations need simulator stubs in lower environments; real-time data affects test repeatability", ""),
    ("3.10", "[MCS] Is seasonal / peak-load testing required (e.g. Black Friday, harvest season, year-end close)?",
     "Seasonal peaks require load test scenarios that model burst traffic patterns, not just sustained load", ""),
])

heading3(doc, "3c.  TMT — Telecom, Media & Technology")
add_question_table(doc, [
    ("3.11", "[TMT] Which sub-domain(s) are in scope?\n(a) Telecom BSS / OSS (billing, CRM, provisioning)\n(b) Streaming / OTT Media Platform\n(c) SaaS / Cloud Platform\n(d) Network Management / NMS\n(e) Digital Advertising / AdTech\n(f) Gaming",
     "BSS/OSS has complex inter-system workflows; OTT platforms need DRM, CDN, and playback testing", "H"),
    ("3.12", "[TMT] For telecom: is the BSS/OSS platform a vendor product (Amdocs, Comverse, CSG, Ericsson) or bespoke?",
     "Vendor BSS/OSS platforms have proprietary UI patterns; ZenseAI.QI may need a custom domain pack", ""),
    ("3.13", "[TMT] For media / OTT: is video playback quality (buffering, resolution switching, CDN failover) in scope?",
     "Playback quality testing requires specialised tooling (e.g. Selenium + video analysis) beyond standard Playwright", ""),
    ("3.14", "[TMT] Is real-time or near-real-time processing (event streaming, 5G latency) part of the NFR profile?",
     "Sub-100ms latency NFRs require protocol-level performance tools, not just HTTP load testing", ""),
    ("3.15", "[TMT] Are multi-tenancy / SaaS isolation requirements (tenant data segregation, rate limiting per tenant) in the test scope?",
     "Multi-tenant testing needs separate credentials per tenant and cross-tenant isolation assertions", ""),
])

insert_page_break(doc)

# ══════════════════════════════════════════════════════════════════════════════
# SECTION 4 — CURRENT TEST TOOLING & ENVIRONMENT
# ══════════════════════════════════════════════════════════════════════════════
heading2(doc, "4.   Current Test Tooling & Environment")
add_para(doc, "Establishes the as-is QE landscape and constraints before introducing new tooling.", size=10.5)

add_question_table(doc, [
    ("4.1", "What is the current test management tool in use? (e.g. Jira + Zephyr Scale, Azure DevOps Test Plans, qTest, Xray, ALM/Octane, TestRail)",
     "ZenseAI.QI integrates natively with Jira and Azure DevOps; other tools may need export/import workflow", "H"),
    ("4.2", "What CI/CD pipeline is in use? (e.g. Azure DevOps Pipelines, Jenkins, GitHub Actions, GitLab CI, Bamboo)",
     "Generated automation must plug into the existing pipeline; trigger strategy depends on pipeline type", ""),
    ("4.3", "What source control system is in use? (GitHub, Azure Repos, Bitbucket, GitLab)",
     "Generated scripts will be committed to source control; branching strategy and PR flow need aligning", ""),
    ("4.4", "Which test environments are available? (DEV / SIT / UAT / Pre-Prod / Prod-Mirror)\nAre any environments shared with other teams or subject to change freezes?",
     "Shared or unstable environments produce unreliable automation results and unreliable performance data", "H"),
    ("4.5", "What is the current automated test coverage? (% of regression automated, number of scripts, tools in use — Selenium, Cypress, Appium, Karate, RestAssured, Postman, etc.)",
     "Current state determines whether migration, augmentation, or greenfield automation is the right approach", "H"),
    ("4.6", "Is there an existing test data management strategy? Is masked / anonymised / synthetic data available in lower environments?",
     "Automation and performance tests require reliable, repeatable, regulation-compliant test data", "H"),
    ("4.7", "Are there network / firewall / proxy restrictions that could prevent browser or API automation from reaching the target environment?",
     "Playwright headless, Appium agents, and API test runners can be blocked by VPN or proxy policies", ""),
    ("4.8", "What defect management process is followed? Is the defect tool the same as the test management tool?",
     "ZenseAI.QI Defect Intelligence can auto-raise defects in Jira/ADO; tool alignment simplifies integration", ""),
])

# ══════════════════════════════════════════════════════════════════════════════
# SECTION 5 — FRAMEWORK MIGRATION
# ══════════════════════════════════════════════════════════════════════════════
heading2(doc, "5.   Framework Migration  (Existing Automation → Target Framework)")
add_para(doc, ("Complete this section if there is an existing automation suite to be migrated or "
               "modernised. Skip if this is a greenfield automation engagement."), size=10.5, italic=True)

add_question_table(doc, [
    ("5.1", "What is the current automation framework(s) in use?\n(a) Selenium (Java / C# / Python)\n(b) Cypress / Playwright (JavaScript/TypeScript)\n(c) Appium / XCUITest / Espresso\n(d) RestAssured / Karate / Postman\n(e) UFT / Tosca / Worksoft\n(f) Other (please specify)",
     "Source framework determines migration complexity, tooling gap analysis, and GitHub Copilot translation strategy", "H"),
    ("5.2", "What is the target automation framework(s)?",
     "Target framework drives ZenseAI.QI generator selection and script template configuration", "H"),
    ("5.3", "Approximately how many test scripts exist in the current suite? How many are actively maintained vs. broken / retired?",
     "Active script count is the primary driver for migration effort estimation", "H"),
    ("5.4", "What design pattern does the current suite use? (POM, Screenplay, Keyword-Driven, Data-Driven, BDD/Cucumber)",
     "Pattern alignment between source and target reduces rewrite effort; misalignment needs re-architecture", ""),
    ("5.5", "Are there shared utilities, helper libraries, reporting integrations, or custom wait strategies that must carry over?",
     "Shared utilities add complexity beyond 1:1 script translation — each must be assessed individually", ""),
    ("5.6", "What test runner and reporting tool is in use? (JUnit, NUnit, TestNG, xUnit, pytest; Allure, ExtentReports, ReportPortal)",
     "Reporting integration is often the most time-consuming part of a framework migration", ""),
    ("5.7", "Are tests running in parallel today? What is the parallelism model (threads, Selenium Grid, cloud grid, device farm)?",
     "Parallelism models differ significantly between frameworks; new model must be designed, not assumed", ""),
    ("5.8", "Is there a preference for a phased migration (by module / criticality) or a full replacement?",
     "Phased migration de-risks delivery but extends the dual-maintenance period; agree the cut-over plan early", ""),
    ("5.9", "Who owns the existing suite — a central CoE, embedded QE in feature teams, or a combination?",
     "Ownership model affects training plan, migration sprint allocation, and ongoing maintenance governance", ""),
])

insert_page_break(doc)

# ══════════════════════════════════════════════════════════════════════════════
# SECTION 6 — USE CASE 1: USER STORY REFINEMENT
# ══════════════════════════════════════════════════════════════════════════════
heading2(doc, "6.   Use Case 1 — User Story Refinement with AI & GitHub Copilot")

add_question_table(doc, [
    ("6.1", "Where are user stories currently authored and maintained? (Jira, Azure DevOps, Confluence, SharePoint, Word docs, Rally)",
     "ZenseAI.QI DeepSpeci ingests from Jira / ADO natively; other sources need file-upload or connector configuration", "H"),
    ("6.2", "What is the typical quality of user stories today — do they follow INVEST criteria? Are acceptance criteria (ACs) commonly present?",
     "Story quality drives the refinement depth setting: light enrichment, full rewrite, or AC-only augmentation", ""),
    ("6.3", "Approximately how many user stories are in the active backlog? What is the sprint throughput (stories per 2-week sprint)?",
     "Volume determines whether real-time or batch refinement mode is more appropriate", ""),
    ("6.4", "Does the team currently have access to GitHub Copilot? If yes, which tier? (Individual, Business, Enterprise)",
     "Enterprise tier enables Copilot Workspace, knowledge base grounding, and fine-tuned completions", "H"),
    ("6.5", "Are there domain-specific glossaries, process documents, API specs, or data dictionaries that should inform story refinement?",
     "These can be ingested into ZenseAI.QI Knowledge Base to ground LLM outputs in customer terminology", ""),
    ("6.6", "What is the expected output of story refinement? (e.g. refined story + ACs, INVEST score, test scenario hints, NFR annotations)",
     "Output format must be agreed before the pipeline is configured; misaligned output creates rework", ""),
    ("6.7", "Who reviews and approves refined stories before they are pushed back to the backlog? (BA, PO, QA Lead)",
     "Approval workflow and role-based access in ZenseAI.QI must mirror the customer's sign-off process", ""),
])

# ══════════════════════════════════════════════════════════════════════════════
# SECTION 7 — USE CASE 2: TEST CASE GENERATION
# ══════════════════════════════════════════════════════════════════════════════
heading2(doc, "7.   Use Case 2 — Test Case Generation")

add_question_table(doc, [
    ("7.1", "What test case format is mandated? (Gherkin / BDD, step-by-step with preconditions, tabular, exploratory charters)",
     "ZenseAI.QI CaseGeni supports all common formats; format must be locked before generation begins", "H"),
    ("7.2", "Should generated test cases be pushed automatically to the test management tool, or exported for manual import?",
     "Native push requires TMS API credentials and field mapping; manual import uses Excel/CSV export", ""),
    ("7.3", "Are there existing test case repositories that should be used to avoid duplication? Can they be exported for ingestion?",
     "Existing cases can be loaded into the KB so ZenseAI.QI generates complementary, not duplicate, coverage", ""),
    ("7.4", "What coverage dimensions are mandatory?\n(a) Functional (positive & negative)\n(b) Boundary / equivalence partitioning\n(c) Security (OWASP / SANS)\n(d) Accessibility (WCAG 2.1 / 2.2)\n(e) Performance / load scenarios\n(f) Localisation / internationalisation\n(g) Compatibility (browser / OS / device matrix)",
     "Each dimension activates a different ZenseAI.QI agent or generator; scope drives effort", "H"),
    ("7.5", "Is requirements-to-test traceability (RTM) a contractual, regulatory, or audit requirement?",
     "ZenseAI.QI generates RTM exports; if mandatory, the requirements source must be linked at project setup", ""),
    ("7.6", "Are test cases expected to include test data inline, or managed separately via a test data service?",
     "Inline data works for simple scenarios; data service integration is needed for complex combinatorial coverage", ""),
    ("7.7", "Who reviews and approves generated test cases before baselining? What is the SLA for review?",
     "Review SLA feeds directly into sprint planning; unclear ownership causes bottlenecks at baseline gates", ""),
])

insert_page_break(doc)

# ══════════════════════════════════════════════════════════════════════════════
# SECTION 8 — USE CASE 3: TEST AUTOMATION
# ══════════════════════════════════════════════════════════════════════════════
heading2(doc, "8.   Use Case 3 — Test Automation  (Web / Mobile / API)")

heading3(doc, "8a.  Web Automation")
add_question_table(doc, [
    ("8.1", "What is the target browser matrix? (Chromium / Chrome, Firefox, WebKit / Safari, Edge)",
     "Browser targets are declared in the automation config and directly affect pipeline execution duration", "H"),
    ("8.2", "Will web automation run on local CI agents or a cloud browser grid (BrowserStack, SauceLabs, LambdaTest, Azure PlaywrightTest)?",
     "Cloud grid adds cost and latency but provides better coverage and parallelism at scale", ""),
    ("8.3", "Does the application use iframes, shadow DOM, canvas elements, or custom web components that need special locator handling?",
     "Non-standard DOM structures need framework-specific strategies (e.g. page.frameLocator(), shadow piercing)", ""),
    ("8.4", "Are there SSO / MFA / CAPTCHA flows that automation must handle or bypass?",
     "MFA flows need token injection or auth bypass configuration in lower environments", "H"),
    ("8.5", "Is visual / UI regression testing required (Applitools, Percy, Playwright visual comparisons)?",
     "Visual testing adds a baseline-creation phase and increases storage costs; scope must be agreed", ""),
    ("8.6", "What reporting format is required? (Allure, HTML report, Azure Test Plans result publish, Slack/Teams notification)",
     "Report format must match stakeholder preferences and pipeline toolchain", ""),
])

heading3(doc, "8b.  Mobile Automation  (complete if mobile is in scope)")
add_question_table(doc, [
    ("8.7", "What is the target device / OS matrix? (min. iOS version, min. Android API level, key device models)",
     "Device matrix determines emulator/simulator config and real-device farm provisioning requirements", "H"),
    ("8.8", "Are real devices required, or are simulators / emulators acceptable for CI pipeline runs?",
     "Real devices catch hardware-specific issues but cost more and need device lab management", ""),
    ("8.9", "Should mobile automation scripts be generated in the same language as web tests, or a different stack? (e.g. Java+Appium vs. JS+WebdriverIO vs. Swift+XCUITest)",
     "Language consistency reduces cross-training cost; platform constraints may force a different stack for native", ""),
    ("8.10", "Are deep links, push notifications, or background app state transitions part of the test scenarios?",
     "These require platform-specific Appium capabilities and test environment pre-conditions", ""),
])

heading3(doc, "8c.  API Automation  (complete if API testing is in scope)")
add_question_table(doc, [
    ("8.11", "What tool / language is preferred for API test automation? (RestAssured/Java, Karate, Postman/Newman, pytest+requests, k6 for functional API tests, Playwright APIRequestContext)",
     "Tool preference affects CI integration, assertion library choice, and ZenseAI.QI generator selection", "H"),
    ("8.12", "Is schema validation (JSON Schema, OpenAPI response validation) required as part of API tests?",
     "Schema validation catches contract breaks early; requires maintaining schema artefacts alongside tests", ""),
    ("8.13", "Are there message queue / event-driven flows (Kafka, RabbitMQ, Azure Service Bus) that must be verified as part of end-to-end API test scenarios?",
     "Async message flows need consumer verification steps and message delay handling in test scripts", ""),
    ("8.14", "What is the expected execution frequency for API tests? (on every PR / nightly / on-demand)",
     "High-frequency API tests should be designed for speed (< 5 min smoke) and reliability (no external deps)", ""),
])

insert_page_break(doc)

# ══════════════════════════════════════════════════════════════════════════════
# SECTION 9 — USE CASE 4: PERFORMANCE TESTING
# ══════════════════════════════════════════════════════════════════════════════
heading2(doc, "9.   Use Case 4 — Performance Testing")

add_question_table(doc, [
    ("9.1", "What performance testing tool is preferred or mandated? (k6, JMeter, Gatling, Azure Load Testing, Locust, NeoLoad, LoadRunner)",
     "ZenseAI.QI Perf-Xi generates k6 and JMeter scripts natively; other tools need custom generator config", "H"),
    ("9.2", "What are the defined SLAs / NFRs?\n(a) Target response time (p95 / p99)\n(b) Throughput (TPS / RPS)\n(c) Error rate threshold\n(d) Apdex score target",
     "Performance scripts must encode pass/fail thresholds aligned to contractual SLAs from day one", "H"),
    ("9.3", "What is the expected peak concurrent user load? Are there known traffic patterns (batch runs, month-end spikes, seasonal peaks)?",
     "The load model (ramp-up, steady state, spike, soak) must be based on realistic traffic data", "H"),
    ("9.4", "Which user journeys / transactions are most performance-critical? Please rank the top 5.",
     "Ranking ensures the first script set focuses on highest business-risk paths, not arbitrary coverage", "H"),
    ("9.5", "Is there an existing performance baseline or historical APM data (Dynatrace, AppDynamics, Datadog, New Relic, Azure Monitor) available?",
     "Baseline data allows regression comparison; APM integration provides infrastructure-level correlation", ""),
    ("9.6", "Are backend APIs / microservices in scope for load testing separately from the UI layer?",
     "API-level load tests are faster to run, cheaper to maintain, and isolate bottlenecks more precisely", ""),
    ("9.7", "Is there a dedicated performance / load test environment, or does testing share SIT/UAT?",
     "Shared environments produce unreliable results; isolation strategy and scheduling must be agreed upfront", "H"),
    ("9.8", "Are there cloud auto-scaling policies in the target environment? Are there cost caps that limit maximum test load?",
     "Auto-scaling can mask performance issues; cost caps constrain peak load scenarios", ""),
    ("9.9", "Are chaos engineering / resilience tests (fault injection, dependency failure simulation) in scope?",
     "Resilience testing requires infrastructure permissions beyond typical QE scope; must involve DevOps / SRE team", ""),
])

# ══════════════════════════════════════════════════════════════════════════════
# SECTION 10 — ZENSEAI.QI PLATFORM READINESS
# ══════════════════════════════════════════════════════════════════════════════
heading2(doc, "10.  ZenseAI.QI Platform Readiness")
add_para(doc, "Ensures the customer environment can support ZenseAI.QI platform onboarding.", size=10.5)

add_question_table(doc, [
    ("10.1", "Does the organisation have access to an LLM API?\n(a) Azure OpenAI (preferred for BFSI data residency)\n(b) OpenAI (GPT-4o / GPT-4.1)\n(c) Google Gemini (Vertex AI)\n(d) Anthropic Claude\n(e) On-premise / private LLM (Ollama, Azure AI Studio private deployment)",
     "ZenseAI.QI requires an LLM API; deployment model affects data residency, latency, and cost", "H"),
    ("10.2", "Is there a preference for a cloud-hosted ZenseAI.QI SaaS instance or an on-premise / private cloud deployment?",
     "On-prem deployment changes infrastructure provisioning, network access, and support model significantly", ""),
    ("10.3", "Are there approved AI / LLM usage policies or a responsible AI governance framework in place?",
     "Some organisations restrict LLM usage for certain data classes; policies must be reviewed before deployment", "H"),
    ("10.4", "Does the organisation have a cloud subscription that supports a vector database or search service?\n(e.g. Azure AI Search, OpenSearch, Pinecone, pgvector on PostgreSQL)",
     "ZenseAI.QI Knowledge Base connectors use vector search for semantic retrieval; storage must be provisioned", ""),
    ("10.5", "How many named users need access to ZenseAI.QI initially? What roles are required? (Admin, Manager, Tester, Viewer, Read-only Stakeholder)",
     "User count and roles determine licensing, SSO group mapping, and role-based access control setup", ""),
    ("10.6", "Is SSO / SAML / OIDC integration required for ZenseAI.QI user authentication?",
     "SSO integration adds 1–2 weeks to onboarding; identity provider details and attribute mapping needed", ""),
    ("10.7", "Should ZenseAI.QI send notifications via existing collaboration tools? (Teams, Slack, email)",
     "Notification integration improves adoption; webhook configuration needed per channel", ""),
])

insert_page_break(doc)

# ══════════════════════════════════════════════════════════════════════════════
# SECTION 11 — GOVERNANCE, COMPLIANCE & SECURITY
# ══════════════════════════════════════════════════════════════════════════════
heading2(doc, "11.  Governance, Compliance & Security")

add_question_table(doc, [
    ("11.1", "Are there data classification policies that restrict content sent to external LLM APIs? (PII, PHI, PCI-DSS, sensitive financial data)",
     "Test inputs and requirements must be sanitised or anonymised before LLM submission; may require on-prem LLM", "H"),
    ("11.2", "Which regulatory frameworks apply to this engagement? (tick all that apply)\nBFSI: PCI-DSS, GDPR, FCA / PRA, Basel III, DORA, SOX, MAS TRM, RBI\nMCS: ISO 27001, GDPR, sector-specific safety standards\nTMT: GDPR, Ofcom, PECR, sector data retention rules\nGeneral: ISO 9001, CMMI",
     "Regulatory frameworks directly affect audit trail requirements, data retention, and security testing scope", "H"),
    ("11.3", "Is there a formal information security vendor assessment process that ZenseAI.QI must pass before use? (Vendor questionnaire, ISMS review, penetration test)",
     "Security reviews can add 4–8 weeks; early initiation is critical to avoid blocking the engagement start", ""),
    ("11.4", "Are there code scanning / SAST / DAST gating policies that generated automation scripts must pass? (SonarQube, Veracode, Checkmarx, Snyk, OWASP ZAP)",
     "Generated scripts must clear existing quality gates; false-positive patterns should be pre-agreed with DevSecOps", ""),
    ("11.5", "Is penetration testing or DAST scanning of the application a deliverable of this engagement?",
     "ZenseAI.QI Secure-Xi generates security test cases; full pen-test requires scoping with security team and legal", ""),
    ("11.6", "What are the data retention requirements for test artefacts (test results, screenshots, logs)? (90 days, 1 year, 7 years for SOX)",
     "Retention policy affects storage sizing and automated purge configuration in the ZenseAI.QI platform", ""),
    ("11.7", "Is there an AI ethics / responsible AI policy that governs how AI-generated test cases or requirements can be used?",
     "Some organisations require human sign-off on all AI-generated artefacts before they are used in production", ""),
])

# ══════════════════════════════════════════════════════════════════════════════
# SECTION 12 — STAKEHOLDERS & AVAILABILITY
# ══════════════════════════════════════════════════════════════════════════════
heading2(doc, "12.  Stakeholders & Availability")

add_question_table(doc, [
    ("12.1", "Who are the primary business and technical stakeholders on the customer side? (Name, Role, Contact details)",
     "Required for governance structure, sign-off authority, and escalation matrix", "H"),
    ("12.2", "Who is the single technical point of contact / QE Lead for day-to-day coordination?",
     "Day-to-day environment access, framework decisions, and tool configuration need a single technical SPOC", "H"),
    ("12.3", "Is there a dedicated QE / test team, or is QE responsibility embedded within feature delivery teams?",
     "Team structure affects onboarding approach: centralised training vs. scaled team-by-team rollout", ""),
    ("12.4", "What is the current QE team skill profile? (e.g. manual testers, Selenium/Java devs, API testers, performance engineers, security testers)",
     "Skill gaps determine the training and upskilling plan required alongside ZenseAI.QI adoption", ""),
    ("12.5", "What is the availability of the QE team for workshops, knowledge transfer, and pilot sprints? (hours per week)",
     "Minimum 4–8 hours/week required in the first two weeks for onboarding; more for active piloting", ""),
    ("12.6", "Are there any blackout / change-freeze periods in the next 3 months? (release windows, regulatory audits, major holidays)",
     "Freeze periods must be avoided for environment access and live test execution", ""),
    ("12.7", "What is the decision-making and approval process for the baseline plan and SOW?",
     "Understanding procurement / legal lead times prevents delays between plan delivery and engagement start", ""),
])

insert_page_break(doc)

# ══════════════════════════════════════════════════════════════════════════════
# SECTION 13 — PRE-ENGAGEMENT READINESS CHECKLIST
# ══════════════════════════════════════════════════════════════════════════════
heading2(doc, "13.  Pre-Engagement Readiness Checklist")
add_para(doc, ("All items below should be confirmed as Ready before the implementation plan is baselined. "
               "Items marked Shared require collaboration between the customer and ZenseAI team."), size=10.5)

heading3(doc, "13.1  Environment & Access")
add_checklist_table(doc, [
    ("SIT / UAT environment URL(s) and test credentials provided to ZenseAI team", "Customer"),
    ("VPN / network / firewall access granted for automation execution agents (web, mobile, API)", "Customer"),
    ("Mobile device farm / emulator access configured (if mobile in scope)", "Customer"),
    ("Source control repository created; ZenseAI team added as contributors", "Customer"),
    ("CI/CD pipeline service account with required permissions provisioned", "Customer"),
    ("Test data set (masked / synthetic) available and seeded in target environment(s)", "Customer"),
    ("API sandbox / stub environment available for downstream integrations", "Customer"),
])

heading3(doc, "13.2  Tooling & Licences")
add_checklist_table(doc, [
    ("LLM API key or Azure OpenAI endpoint procured and shared securely via vault", "Customer"),
    ("GitHub Copilot licences assigned to QE team members", "Customer"),
    ("Vector search / knowledge base service provisioned (Azure AI Search / pgvector / OpenSearch)", "Shared"),
    ("Test management tool API credentials (Jira / ADO / qTest) provided", "Customer"),
    ("Target automation framework SDK / runtime confirmed on CI agents (.NET 8, Node 20, JDK 21, etc.)", "Customer"),
    ("Performance testing tool licence confirmed (k6 Cloud / JMeter / Azure Load Testing / NeoLoad)", "Customer"),
    ("Mobile automation tool licence confirmed if real-device cloud used (BrowserStack / AWS Device Farm)", "Customer"),
])

heading3(doc, "13.3  Knowledge & Documentation")
add_checklist_table(doc, [
    ("Existing automation test suite shared with ZenseAI team (read-only access)", "Customer"),
    ("Sample user stories / requirements (10–15) provided for ZenseAI.QI pilot run", "Customer"),
    ("Domain glossary, acceptance criteria templates, and process documentation shared", "Customer"),
    ("Application architecture diagram and API documentation (OpenAPI / Swagger / WSDL) provided", "Customer"),
    ("NFR / SLA documentation shared for performance test baseline", "Customer"),
    ("Industry-specific compliance requirements documented and shared", "Customer"),
])

heading3(doc, "13.4  Governance & Security")
add_checklist_table(doc, [
    ("Data classification confirmed — no PII/PHI/PCI data in pilot story or requirement inputs", "Customer"),
    ("Information security vendor assessment initiated for ZenseAI.QI platform", "Shared"),
    ("AI / LLM data processing agreement (DPA) reviewed and approved", "Customer"),
    ("Responsible AI / AI ethics policy reviewed and sign-off obtained for AI-generated artefacts", "Customer"),
    ("Code scanning / SAST gating policy understood; false-positive exceptions pre-agreed", "Shared"),
    ("Stakeholder RACI / sign-off matrix agreed", "Shared"),
])

insert_page_break(doc)

# ══════════════════════════════════════════════════════════════════════════════
# SECTION 14 — NEXT STEPS
# ══════════════════════════════════════════════════════════════════════════════
heading2(doc, "14.  Next Steps")

tbl = doc.add_table(rows=1, cols=4)
tbl.style = "Table Grid"
tbl.alignment = WD_TABLE_ALIGNMENT.LEFT
hdr = tbl.rows[0].cells
for cell, h in zip(hdr, ["#", "Action", "Owner", "Target Date"]):
    set_cell_bg(cell, NAVY)
    add_run(cell.paragraphs[0], h, bold=True, size=10, color=WHITE)

next_steps = [
    ("1", "Customise this questionnaire with customer name and applicable sections; share with customer stakeholders", "ZenseAI Team"),
    ("2", "Schedule a 90-minute discovery workshop to walk through responses and clarify answers", "Shared"),
    ("3", "ZenseAI team produces tailored baseline implementation plan + effort estimates based on responses", "ZenseAI Team"),
    ("4", "Baseline plan shared with customer for review, challenge, and approval", "Shared"),
    ("5", "Readiness checklist items actioned in parallel with plan review", "Customer"),
    ("6", "Formal SOW / approval signed — proceed to Pilot Sprint", "[Customer]"),
]
for idx, (num, action, owner) in enumerate(next_steps):
    tr = tbl.add_row()
    cells = tr.cells
    bg = ROW_ODD if idx % 2 == 0 else ROW_EVN
    set_cell_bg(cells[0], bg)
    cells[0].paragraphs[0].alignment = WD_ALIGN_PARAGRAPH.CENTER
    add_run(cells[0].paragraphs[0], num, bold=True, size=10.5, color=BLUE)
    set_cell_bg(cells[1], bg)
    add_run(cells[1].paragraphs[0], action, size=10.5)
    set_cell_bg(cells[2], bg)
    add_run(cells[2].paragraphs[0], owner, size=10.5)
    set_cell_bg(cells[3], YELLOW)
    add_run(cells[3].paragraphs[0], "TBD", size=9.5, italic=True,
            color=RGBColor(0xAA,0xAA,0xAA))
    for c in cells:
        for side in ["top","bottom","left","right"]:
            set_cell_border(c, **{side: border_val()})

for row in tbl.rows:
    for i, w in zip(range(4), [0.8, 9.8, 2.5, 1.7]):
        row.cells[i].width = Cm(w)

doc.add_paragraph()

# ── FOOTER NOTE ──────────────────────────────────────────────────────────────
p = doc.add_paragraph()
p.paragraph_format.space_before = Pt(24)
add_run(p, ("ZenseAI · QI Platform  |  Pre-Requisite Questionnaire & Discovery Checklist  |  v2.0 Generic  |  June 2026\n"
            "This is a reusable template applicable to Web, Mobile, API, BFSI, MCS, and TMT engagements. "
            "Customise [Customer Name] and remove inapplicable sections before sharing externally."),
        size=9, italic=True, color=RGBColor(0x88,0x88,0x88))
p.alignment = WD_ALIGN_PARAGRAPH.CENTER

# ── SAVE ─────────────────────────────────────────────────────────────────────
doc.save(OUT)
print(f"Saved: {OUT}")
