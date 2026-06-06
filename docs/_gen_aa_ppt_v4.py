"""
Generate AA_ZenseAI.QI Offerings V4.0.pptx
Based on V3.0 with recommended changes from June 2026 internal review.

Changes applied:
1. Slide 1: Date → June 2026
2. Slide 2: Remove "Competitive Pressure" box; rename "Opportunities" → "Areas of Improvement"
3. Slide 4 (As-Is): "towers" → "portfolios"; remove CTS references
4. NEW Slide 7: Phase 1 — Quick Wins Within Existing Team
5. NEW Slide 8: Phase 2 — Scale-Up with Additional Investment
6. NEW Slide 9: Security & Deployment Architecture
7. Slide 9→12: "What we need from this group" → "What we need from The AA"
8. Slide 10: Thank you date → June 2026
"""

from pptx import Presentation
from pptx.util import Inches, Pt, Emu
from pptx.dml.color import RGBColor
from pptx.enum.text import PP_ALIGN
from pptx.util import Inches, Pt
from pptx.oxml.ns import qn
from lxml import etree
import copy, os

SRC = '/Users/AG125765/Library/CloudStorage/OneDrive-ZensarTechnologiesLtd/Zensar Docs/Proposals/2026/AA/AA_ZenseAI.QI Offerings V3.0.pptx'
OUT = '/Users/AG125765/Library/CloudStorage/OneDrive-ZensarTechnologiesLtd/Zensar Docs/Proposals/2026/AA/AA_ZenseAI.QI Offerings V4.0.pptx'

# ─── Colour palette ───────────────────────────────────────────────────────────
NAVY   = RGBColor(0x0D, 0x1B, 0x3E)
TEAL   = RGBColor(0x00, 0xA8, 0xA0)
WHITE  = RGBColor(0xFF, 0xFF, 0xFF)
LGRAY  = RGBColor(0xF4, 0xF6, 0xF9)
DGRAY  = RGBColor(0x44, 0x44, 0x55)
GREEN  = RGBColor(0x00, 0x7A, 0x4B)
AMBER  = RGBColor(0xE0, 0x8C, 0x00)
BLUE2  = RGBColor(0x1E, 0x5F, 0xAD)

W = Inches(13.33)
H = Inches(7.5)

# ─── Helpers ──────────────────────────────────────────────────────────────────

def rgb_hex(rgb):
    return str(rgb)

def add_rect(slide, l, t, w, h, fill_rgb=None, border_rgb=None, border_pt=0):
    shape = slide.shapes.add_shape(1, l, t, w, h)  # MSO_SHAPE_TYPE.RECTANGLE=1
    fill = shape.fill
    if fill_rgb:
        fill.solid()
        fill.fore_color.rgb = fill_rgb
    else:
        fill.background()
    line = shape.line
    if border_rgb and border_pt:
        line.color.rgb = border_rgb
        line.width = Pt(border_pt)
    else:
        line.fill.background()
    shape.shadow.inherit = False
    return shape

def add_text_box(slide, l, t, w, h, text, font_size=12, bold=False,
                 color=WHITE, align=PP_ALIGN.LEFT, wrap=True, italic=False):
    txb = slide.shapes.add_textbox(l, t, w, h)
    tf = txb.text_frame
    tf.word_wrap = wrap
    para = tf.paragraphs[0]
    para.alignment = align
    run = para.add_run()
    run.text = text
    run.font.size = Pt(font_size)
    run.font.bold = bold
    run.font.italic = italic
    run.font.color.rgb = color
    return txb

def add_label(slide, l, t, w, h, label, val, label_size=8, val_size=11,
              label_col=TEAL, val_col=WHITE, bg=None):
    if bg:
        add_rect(slide, l, t, w, h, fill_rgb=bg)
    add_text_box(slide, l, t, w, Inches(0.25), label, label_size, True, label_col)
    add_text_box(slide, l, t+Inches(0.25), w, h-Inches(0.25), val, val_size, False, val_col, wrap=True)

def slide_header(slide, tag, title, subtitle=None):
    """Standard header bar: tag pill + title + optional subtitle"""
    # Tag pill
    add_rect(slide, Inches(0.5), Inches(0.28), Inches(1.6), Inches(0.3), TEAL)
    add_text_box(slide, Inches(0.5), Inches(0.28), Inches(1.6), Inches(0.3),
                 tag, 7, True, WHITE, PP_ALIGN.CENTER)
    # Title
    add_text_box(slide, Inches(2.3), Inches(0.18), Inches(9.5), Inches(0.5),
                 title, 22, True, NAVY, PP_ALIGN.LEFT)
    if subtitle:
        add_text_box(slide, Inches(2.3), Inches(0.65), Inches(9.5), Inches(0.3),
                     subtitle, 10, False, DGRAY, PP_ALIGN.LEFT)
    # Divider line
    ln = slide.shapes.add_shape(1, Inches(0.5), Inches(0.95), Inches(12.33), Pt(1.5))
    ln.fill.solid(); ln.fill.fore_color.rgb = TEAL
    ln.line.fill.background()

def brand_bug(slide):
    """Bottom-right brand bug"""
    add_text_box(slide, Inches(9.5), Inches(7.1), Inches(3.5), Inches(0.3),
                 "ZenseAI.QI  •  AI-Led Quality Intelligence", 7, False, DGRAY, PP_ALIGN.RIGHT)

def confidential_footer(slide, page_no, total=13):
    add_text_box(slide, Inches(0.5), Inches(7.1), Inches(6), Inches(0.3),
                 f"Zensar QE/QI Practice  •  Confidential  •  June 2026", 7, False, DGRAY)
    add_text_box(slide, Inches(11.5), Inches(7.1), Inches(1.5), Inches(0.3),
                 f"{page_no} / {total}", 7, False, DGRAY, PP_ALIGN.RIGHT)

def bullet_block(slide, l, t, w, items, title=None, title_color=TEAL,
                 bullet_color=DGRAY, font_size=10, spacing=0.3):
    y = t
    if title:
        add_text_box(slide, l, y, w, Inches(0.3), title, 10, True, title_color)
        y += Inches(0.32)
    for item in items:
        add_text_box(slide, l+Inches(0.18), y, w-Inches(0.18), Inches(spacing+0.05),
                     f"▸  {item}", font_size, False, bullet_color)
        y += Inches(spacing)
    return y

def table_on_slide(slide, l, t, w, col_widths, headers, rows,
                   hdr_fill=NAVY, hdr_text=WHITE,
                   alt_fill=LGRAY, row_fill=WHITE):
    """Build a simple table using rectangles (avoids pptx table quirks)."""
    row_h = Inches(0.38)
    hdr_h = Inches(0.42)

    # Header
    x = l
    for ci, hdr in enumerate(headers):
        cw = col_widths[ci]
        add_rect(slide, x, t, cw, hdr_h, fill_rgb=hdr_fill)
        add_text_box(slide, x+Inches(0.05), t+Inches(0.06), cw-Inches(0.1), hdr_h-Inches(0.06),
                     hdr, 9, True, hdr_text)
        x += cw

    # Rows
    for ri, row in enumerate(rows):
        y = t + hdr_h + ri * row_h
        fill = alt_fill if ri % 2 == 0 else row_fill
        x = l
        for ci, cell in enumerate(row):
            cw = col_widths[ci]
            add_rect(slide, x, y, cw, row_h, fill_rgb=fill,
                     border_rgb=RGBColor(0xCC,0xCC,0xCC), border_pt=0.5)
            add_text_box(slide, x+Inches(0.05), y+Inches(0.04), cw-Inches(0.1),
                         row_h-Inches(0.08), cell, 8.5, False, DGRAY)
            x += cw

# ─── Load source deck ─────────────────────────────────────────────────────────

prs = Presentation(SRC)
# slide layout refs
blank_layout = prs.slide_layouts[6]   # blank

# ─── SLIDE 1: Cover — update date ─────────────────────────────────────────────
slide1 = prs.slides[0]
for shape in slide1.shapes:
    if shape.has_text_frame:
        for para in shape.text_frame.paragraphs:
            for run in para.runs:
                if "May 2026" in run.text:
                    run.text = run.text.replace("May 2026", "June 2026")

# ─── SLIDE 2: Current State — rename "Opportunities"→"Areas of Improvement" and remove competitive content ──
slide2 = prs.slides[1]
for shape in slide2.shapes:
    if shape.has_text_frame:
        for para in shape.text_frame.paragraphs:
            for run in para.runs:
                if "Opportunities" == run.text.strip():
                    run.text = "Areas of Improvement"
                if "Competitive Pressure" in run.text:
                    run.text = ""
                if "CTS running CAARS POC" in run.text:
                    run.text = ""
                if "Risk of automation scope loss" in run.text:
                    run.text = ""
                if "Need AI-led differentiation" in run.text:
                    run.text = ""
                if "Client expects proactive ideas" in run.text:
                    run.text = ""
                if "Testing Window" in run.text:
                    run.text = ""
                if "gaps" in run.text.lower() and "gaps" == run.text.strip().lower():
                    run.text = run.text.replace("gaps", "areas of improvement")

# ─── SLIDE 4: As-Is — "towers" → "portfolios"; remove CTS references ──────────
slide4 = prs.slides[3]
for shape in slide4.shapes:
    if shape.has_text_frame:
        for para in shape.text_frame.paragraphs:
            for run in para.runs:
                if "towers" in run.text:
                    run.text = run.text.replace("towers", "portfolios")
                if "tower" in run.text:
                    run.text = run.text.replace("tower", "portfolio")
                if "CTS running CAARS POC" in run.text:
                    run.text = ""
                if "Risk of automation scope loss" in run.text:
                    run.text = ""
                # Fix "cross-tower" phrasing
                if "cross-tower" in run.text:
                    run.text = run.text.replace("cross-tower", "cross-portfolio")

# ─── SLIDE 9: "What we need from this group" → "What we need from The AA" ──────
slide9 = prs.slides[8]
for shape in slide9.shapes:
    if shape.has_text_frame:
        for para in shape.text_frame.paragraphs:
            for run in para.runs:
                if "What we need from this group" in run.text:
                    run.text = run.text.replace(
                        "What we need from this group",
                        "What we need from The AA to progress"
                    )
                if "Five actions" in run.text:
                    run.text = run.text.replace(
                        "Five actions to start the journey",
                        "Six asks to start the journey"
                    )
                # Add 6th item context — we'll handle by modifying existing text
                if "May 2026" in run.text:
                    run.text = run.text.replace("May 2026", "June 2026")

# ─── SLIDE 10: Thank you — date ────────────────────────────────────────────────
slide10 = prs.slides[9]
for shape in slide10.shapes:
    if shape.has_text_frame:
        for para in shape.text_frame.paragraphs:
            for run in para.runs:
                if "May 2026" in run.text:
                    run.text = run.text.replace("May 2026", "June 2026")

# ─── Helper: insert blank slide at position ───────────────────────────────────
def insert_blank_slide_at(prs, position):
    """Insert a blank slide at the given index."""
    template = prs.slide_layouts[6]
    new_slide = prs.slides.add_slide(template)
    # Move slide to correct position (it's currently at the end)
    xml_slides = prs.slides._sldIdLst
    slides_list = list(xml_slides)
    # The new slide is last — move to `position`
    new_elem = slides_list[-1]
    xml_slides.remove(new_elem)
    xml_slides.insert(position, new_elem)
    # Return the slide object (need to re-fetch)
    return prs.slides[position]

# Insert 3 new slides after slide 6 (index 6, 7, 8) — pushing existing 7-10 to 10-13
# We insert in reverse order so indices stay valid
insert_blank_slide_at(prs, 6)  # will become slide 7
insert_blank_slide_at(prs, 7)  # will become slide 8
insert_blank_slide_at(prs, 8)  # will become slide 9

# ─── NEW SLIDE 7: Phase 1 — Quick Wins Within Existing Team ───────────────────
s7 = prs.slides[6]
add_rect(s7, 0, 0, W, H, fill_rgb=LGRAY)
add_rect(s7, 0, 0, Inches(0.08), H, fill_rgb=TEAL)

slide_header(s7,
    "PHASE 1  •  THE AA",
    "Quick Wins Within the Existing Team",
    "Confidence-building actions — no additional investment, no new tooling required")

# Phase banner
add_rect(s7, Inches(0.5), Inches(1.1), Inches(12.33), Inches(0.45), fill_rgb=NAVY)
add_text_box(s7, Inches(0.5), Inches(1.1), Inches(12.33), Inches(0.45),
    "What Zensar can deliver within the current team construct — Zensar-hosted, no AA infrastructure required",
    10, False, WHITE, PP_ALIGN.CENTER)

# 4 initiative cards
cards = [
    {
        "num": "01",
        "title": "Silent PDF Validation POC",
        "where": "Lace → Paragon (500+ docs)",
        "owner": "Pranusha + ShivaKrishna (SMEs)",
        "timeline": "Weeks 1–2",
        "outcome": "70%+ manual effort reduced — deliver proof before formal ask",
        "color": TEAL,
    },
    {
        "num": "02",
        "title": "CAARS Automation MVP",
        "where": "500+ manual TCs → Playwright C# scaffold",
        "owner": "Rishikesh",
        "timeline": "Weeks 2–4",
        "outcome": "Counter competitor POC; show working automation before any SOW",
        "color": BLUE2,
    },
    {
        "num": "03",
        "title": "Flaky Test Diagnosis",
        "where": "BCAS + Payment Gateway pipelines",
        "owner": "Rishikesh",
        "timeline": "Week 2",
        "outcome": "Reduce daily rerun cost; root cause surfaced via Defect Intelligence",
        "color": GREEN,
    },
    {
        "num": "04",
        "title": "Story Refinement Pilot",
        "where": "1 epic through DeepSpeci → CaseGeni",
        "owner": "QA Lead",
        "timeline": "Week 3",
        "outcome": "40–60% test-design effort saved — live demo-ready output",
        "color": AMBER,
    },
]

card_w = Inches(2.9)
card_h = Inches(4.5)
start_x = Inches(0.5)
start_y = Inches(1.72)
gap = Inches(0.18)

for ci, card in enumerate(cards):
    x = start_x + ci * (card_w + gap)
    y = start_y

    # Card background
    add_rect(s7, x, y, card_w, card_h, fill_rgb=WHITE,
             border_rgb=card["color"], border_pt=1.5)

    # Number badge
    add_rect(s7, x, y, Inches(0.55), Inches(0.55), fill_rgb=card["color"])
    add_text_box(s7, x, y, Inches(0.55), Inches(0.55),
                 card["num"], 14, True, WHITE, PP_ALIGN.CENTER)

    # Title
    add_text_box(s7, x+Inches(0.6), y+Inches(0.05), card_w-Inches(0.65),
                 Inches(0.5), card["title"], 11, True, card["color"])

    yy = y + Inches(0.62)
    add_rect(s7, x, yy, card_w, Pt(1.5), fill_rgb=RGBColor(0xEE,0xEE,0xEE))
    yy += Inches(0.12)

    for lbl, val in [("WHERE", card["where"]), ("OWNER", card["owner"]),
                     ("TIMELINE", card["timeline"])]:
        add_text_box(s7, x+Inches(0.12), yy, card_w-Inches(0.18),
                     Inches(0.22), lbl, 7, True, card["color"])
        yy += Inches(0.22)
        add_text_box(s7, x+Inches(0.12), yy, card_w-Inches(0.18),
                     Inches(0.28), val, 9, False, DGRAY)
        yy += Inches(0.32)

    # Outcome
    add_rect(s7, x, y+card_h-Inches(1.0), card_w, Inches(1.0), fill_rgb=card["color"])
    add_text_box(s7, x+Inches(0.1), y+card_h-Inches(0.95),
                 card_w-Inches(0.15), Inches(0.2), "OUTCOME", 7, True, WHITE)
    add_text_box(s7, x+Inches(0.1), y+card_h-Inches(0.75),
                 card_w-Inches(0.15), Inches(0.7), card["outcome"], 9, False, WHITE, wrap=True)

confidential_footer(s7, 7, 13)
brand_bug(s7)

# ─── NEW SLIDE 8: Phase 2 — Scale-Up ──────────────────────────────────────────
s8 = prs.slides[7]
add_rect(s8, 0, 0, W, H, fill_rgb=LGRAY)
add_rect(s8, 0, 0, Inches(0.08), H, fill_rgb=TEAL)

slide_header(s8,
    "PHASE 2  •  THE AA",
    "Scale-Up with Additional Investment",
    "Zensar + extended team — productive gains → future savings & optimisation")

# Phase banner
add_rect(s8, Inches(0.5), Inches(1.1), Inches(12.33), Inches(0.45), fill_rgb=NAVY)
add_text_box(s8, Inches(0.5), Inches(1.1), Inches(12.33), Inches(0.45),
    "Full ZenseAI.QI platform deployed inside AA's Azure tenant — tenant-isolated, BYO-LLM, no data residency concerns",
    10, False, WHITE, PP_ALIGN.CENTER)

# Left: What's Added
left_w = Inches(5.5)
left_x = Inches(0.5)
top_y  = Inches(1.72)

add_rect(s8, left_x, top_y, left_w, Inches(5.15), fill_rgb=WHITE,
         border_rgb=NAVY, border_pt=1)
add_rect(s8, left_x, top_y, left_w, Inches(0.38), fill_rgb=NAVY)
add_text_box(s8, left_x+Inches(0.1), top_y+Inches(0.07), left_w, Inches(0.3),
             "WHAT'S ADDED IN PHASE 2", 10, True, WHITE)

initiatives = [
    ("ZenseAI.QI platform", "Deployed in AA's Azure cloud — tenant-isolated, OWASP-hardened"),
    ("Knowledge Base (RAG)", "Ingests SAP flows, Lace scenarios, CAARS domain rules, Jira/Zephyr history"),
    ("Mobile Testing Capability", "Playwright mobile / Appium ramp — fills current zero-capability gap"),
    ("Cross-portfolio Defect Intel", "Predictive risk scoring on changed code across all 3 portfolios"),
    ("ZenRIA In-App Assistant", "Live failure explanations & answer queries in natural language"),
    ("Insight360 Dashboard", "Replaces Excel + Zephyr duplication — single cross-portfolio QI view"),
    ("SAP Agentic AI", "Bridge TOSCA + Cloud ALM for undocumented SAP flows"),
]

yy = top_y + Inches(0.45)
for init, desc in initiatives:
    add_text_box(s8, left_x+Inches(0.15), yy, left_w-Inches(0.2),
                 Inches(0.22), f"▸  {init}", 9.5, True, NAVY)
    yy += Inches(0.22)
    add_text_box(s8, left_x+Inches(0.35), yy, left_w-Inches(0.4),
                 Inches(0.25), desc, 8.5, False, DGRAY)
    yy += Inches(0.3)

# Right: Investment → ROI
right_x = Inches(6.3)
right_w = Inches(6.53)

add_rect(s8, right_x, top_y, right_w, Inches(5.15), fill_rgb=WHITE,
         border_rgb=TEAL, border_pt=1)
add_rect(s8, right_x, top_y, right_w, Inches(0.38), fill_rgb=TEAL)
add_text_box(s8, right_x+Inches(0.1), top_y+Inches(0.07), right_w, Inches(0.3),
             "INVESTMENT → ROI", 10, True, WHITE)

roi_items = [
    ("Platform Licence", "~$150–300/month for 8–15 named users\n(based on $280/month for 15–20 users on current Zensar platform)"),
    ("Additional Resource", "1–2 QI engineers (Zensar/non-Zensar mix)\nfor onboarding, configuration & knowledge capture"),
    ("Effort Saving", "40–70% reduction in manual test-design effort\n(DeepSpeci + CaseGeni across all 3 portfolios)"),
    ("Defect Leakage", "30%+ reduction via Defect Intelligence + predictive risk scoring"),
    ("PDF Automation", "70%+ saving on 500+ Lace/Paragon document scenarios\ncurrently fully manual"),
    ("Future Optimisation", "Once pipeline established, team size can be rationalised;\nROI compounds as Knowledge Base grows"),
]

yy = top_y + Inches(0.5)
for lbl, val in roi_items:
    add_text_box(s8, right_x+Inches(0.15), yy, right_w-Inches(0.2),
                 Inches(0.22), lbl, 9.5, True, TEAL)
    yy += Inches(0.22)
    add_text_box(s8, right_x+Inches(0.35), yy, right_w-Inches(0.4),
                 Inches(0.3), val, 8.5, False, DGRAY)
    yy += Inches(0.34)

confidential_footer(s8, 8, 13)
brand_bug(s8)

# ─── NEW SLIDE 9: Security & Deployment Architecture ──────────────────────────
s9 = prs.slides[8]
add_rect(s9, 0, 0, W, H, fill_rgb=LGRAY)
add_rect(s9, 0, 0, Inches(0.08), H, fill_rgb=TEAL)

slide_header(s9,
    "SECURITY  •  THE AA",
    "Security & Deployment Architecture",
    "How ZenseAI.QI is secured and deployed — answering data-residency and agentic-AI governance questions")

# Two column layout: Phase 1 (POC) and Phase 2 (Production)
col_y = Inches(1.1)
col_h = Inches(5.6)
col1_x = Inches(0.5)
col2_x = Inches(6.75)
col_w  = Inches(6.0)

# Phase 1 column
add_rect(s9, col1_x, col_y, col_w, col_h, fill_rgb=WHITE,
         border_rgb=TEAL, border_pt=1.2)
add_rect(s9, col1_x, col_y, col_w, Inches(0.42), fill_rgb=TEAL)
add_text_box(s9, col1_x+Inches(0.1), col_y+Inches(0.08), col_w, Inches(0.3),
             "PHASE 1 — POC  (Zensar-hosted)", 11, True, WHITE)

p1_layers = [
    ("Browser / Client", "AA testers access via browser — no install required"),
    ("Zensar Azure Perimeter", "Frontend + orchestration hosted in Zensar's Azure tenant"),
    ("API Gateway", "JWT-authenticated; HTTPS only; rate-limited"),
    ("Agent Orchestration", "Agents scoped to QE pipeline — no write-access to prod systems"),
    ("LLM Layer (BYO)", "Zensar's Azure OpenAI endpoint; AA data processed in EU region"),
    ("Data Boundary", "No AA production data ingested during POC; sample artefacts only"),
]

yp = col_y + Inches(0.52)
for layer, desc in p1_layers:
    add_rect(s9, col1_x+Inches(0.12), yp, col_w-Inches(0.24), Inches(0.72),
             fill_rgb=LGRAY, border_rgb=TEAL, border_pt=0.5)
    add_text_box(s9, col1_x+Inches(0.2), yp+Inches(0.05),
                 col_w-Inches(0.35), Inches(0.25), layer, 9, True, NAVY)
    add_text_box(s9, col1_x+Inches(0.2), yp+Inches(0.27),
                 col_w-Inches(0.35), Inches(0.38), desc, 8.5, False, DGRAY)
    yp += Inches(0.8)

# Phase 2 column
add_rect(s9, col2_x, col_y, col_w, col_h, fill_rgb=WHITE,
         border_rgb=NAVY, border_pt=1.2)
add_rect(s9, col2_x, col_y, col_w, Inches(0.42), fill_rgb=NAVY)
add_text_box(s9, col2_x+Inches(0.1), col_y+Inches(0.08), col_w, Inches(0.3),
             "PHASE 2 — PRODUCTION  (AA Azure Tenant)", 11, True, WHITE)

p2_layers = [
    ("AA Azure Tenant Boundary", "All platform components deployed inside AA's own Azure subscription"),
    ("Entra ID / SSO", "SAML/OIDC integration — AA's existing identity provider; MFA enforced"),
    ("API Gateway + WAF", "Azure APIM + WAF; OWASP ZAP scan pre-deployment; Secure-Xi agent ongoing"),
    ("Agent Orchestration", "Multi-agent pipeline; DeepVal security scorecard per agent; audit logs"),
    ("LLM Layer", "Azure AI Foundry (preferred) — data stays in AA's tenant; no cross-tenant egress"),
    ("Encryption & Secrets", "AES-256-GCM for all integration secrets; keys never exposed in browser/logs"),
    ("Monitoring", "Observability layer: cost tracking, agent activity, failure alerting — Insight360"),
]

yp = col_y + Inches(0.52)
for layer, desc in p2_layers:
    add_rect(s9, col2_x+Inches(0.12), yp, col_w-Inches(0.24), Inches(0.72),
             fill_rgb=LGRAY, border_rgb=NAVY, border_pt=0.5)
    add_text_box(s9, col2_x+Inches(0.2), yp+Inches(0.05),
                 col_w-Inches(0.35), Inches(0.25), layer, 9, True, NAVY)
    add_text_box(s9, col2_x+Inches(0.2), yp+Inches(0.27),
                 col_w-Inches(0.35), Inches(0.38), desc, 8.5, False, DGRAY)
    yp += Inches(0.8)

confidential_footer(s9, 9, 13)
brand_bug(s9)

# ─── Save ─────────────────────────────────────────────────────────────────────
prs.save(OUT)
print(f"Saved: {OUT}")
print(f"Total slides: {len(prs.slides)}")
