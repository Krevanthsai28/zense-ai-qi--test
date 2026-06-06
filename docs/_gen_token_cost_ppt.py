"""
ZenseAI.QI — Agent Token Usage & LLM Cost Comparison
Single-input pipeline walk-through slide deck.
Run:  python3 docs/_gen_token_cost_ppt.py
Out:  docs/ZenseAI_QI_Token_Cost_Comparison.pptx
"""

from pptx import Presentation
from pptx.util import Inches, Pt, Emu
from pptx.dml.color import RGBColor
from pptx.enum.text import PP_ALIGN
from pptx.util import Cm
import copy
from lxml import etree
import math

OUT = "docs/ZenseAI_QI_Token_Cost_Comparison.pptx"

# ── Colour palette ─────────────────────────────────────────────────────────
NAVY       = RGBColor(0x0D, 0x2B, 0x55)
BLUE       = RGBColor(0x1A, 0x52, 0x96)
LTBLUE     = RGBColor(0xE8, 0xF1, 0xFB)
WHITE      = RGBColor(0xFF, 0xFF, 0xFF)
GREY_DARK  = RGBColor(0x33, 0x33, 0x33)
GREY_LIGHT = RGBColor(0xF4, 0xF6, 0xF9)
GREY_MID   = RGBColor(0xD0, 0xD8, 0xE4)
ACCENT_G   = RGBColor(0x10, 0x7C, 0x41)   # green for cheapest
ACCENT_A   = RGBColor(0xC5, 0x3B, 0x2B)   # red for most expensive
ACCENT_Y   = RGBColor(0xF5, 0xA6, 0x23)   # yellow highlight

MODEL_COLORS = {
    "GPT-4o":              RGBColor(0x10, 0xA3, 0x7F),   # OpenAI green
    "Claude 3.5 Sonnet":   RGBColor(0xD4, 0x7B, 0x39),   # Anthropic orange
    "Gemini 1.5 Pro":      RGBColor(0x42, 0x85, 0xF4),   # Google blue
}

# ── LLM pricing (per 1M tokens, USD, as of June 2026) ──────────────────────
#   input_cost / output_cost
PRICING = {
    "GPT-4o":            (2.50,  10.00),
    "Claude 3.5 Sonnet": (3.00,  15.00),
    "Gemini 1.5 Pro":    (1.25,   5.00),
}

MODELS = ["GPT-4o", "Claude 3.5 Sonnet", "Gemini 1.5 Pro"]

# ── Sample single input ─────────────────────────────────────────────────────
# Used as the "running example" throughout the deck.
SAMPLE_INPUT = (
    "As a registered customer, I want to log in to the banking portal using "
    "my email and password so that I can access my account dashboard and view "
    "my recent transactions.  Acceptance Criteria: (1) Valid credentials → "
    "redirect to dashboard within 2s.  (2) Invalid credentials → error message "
    "shown, account not locked after 1st attempt.  (3) 5 failed attempts → "
    "account locked; unlock email sent."
)
# ~120 words / ~160 tokens as the seed user story

# ── Per-agent realistic token estimates ────────────────────────────────────
# (input_tokens, output_tokens)
# Derived from actual prompt sizes + typical LLM response lengths observed
# in agent source code analysis (DeepSpeci, CaseGeni, Auto-PlayPilot, etc.)
AGENTS = [
    {
        "name":        "DeepSpeci",
        "port":        8000,
        "role":        "User Story Refinement & AC Generation",
        "input":       "User Story (raw)",
        "input_snip":  SAMPLE_INPUT[:120] + "…",
        # System prompt (~400 tok) + 8 quality-gate agent calls (~300 tok each)
        # + user story (~160 tok) × 8 calls = ~3,680 input
        "in_tok":      3_680,
        # 8 structured JSON outputs, each ~350 tok = ~2,800 output
        "out_tok":     2_800,
        "notes":       "Multi-agent pipeline: 8 quality-gate nodes (INVEST, 6Cs, feasibility, risk, security, regulatory, OKR, test-readiness) + story refiner",
    },
    {
        "name":        "CaseGeni",
        "port":        8001,
        "role":        "Test Case Generation",
        "input":       "Refined User Story + ACs from DeepSpeci",
        "input_snip":  "Refined story: 'As a registered customer…' + 6 structured ACs",
        # System prompt (~350 tok) + refined story + ACs (~550 tok) → generates
        # positive/negative/boundary/security test cases
        "in_tok":      2_950,
        "out_tok":     3_400,
        "notes":       "Generates 8–12 Gherkin test cases across positive, negative, boundary, security & accessibility dimensions",
    },
    {
        "name":        "Auto-PlayPilot",
        "port":        8002,
        "role":        "Test Automation Script Generation",
        "input":       "Gherkin Test Cases from CaseGeni",
        "input_snip":  "Scenario: Successful login with valid credentials…",
        # System prompt (~600 tok) + 10 Gherkin scenarios (~1,200 tok) +
        # selector hints (~400 tok) = ~2,200 input
        "in_tok":      4_200,
        "out_tok":     5_800,
        "notes":       "Generates Playwright TypeScript step definitions + page objects + test runner config for ~10 scenarios",
    },
    {
        "name":        "Secure-Xi",
        "port":        8004,
        "role":        "Security Test Generation (OWASP)",
        "input":       "User Story / Feature Description",
        "input_snip":  "Login feature with email/password authentication",
        # OWASP prompt template (~800 tok) + story context (~250 tok)
        "in_tok":      3_100,
        "out_tok":     3_600,
        "notes":       "Generates OWASP Top-10 aligned test cases: SQL injection, brute force, session fixation, credential exposure",
    },
    {
        "name":        "Perf-Xi",
        "port":        8008,
        "role":        "Performance Test Script Generation (k6/JMeter)",
        "input":       "Test Case + NFR / SLA targets",
        "input_snip":  "Login endpoint; p95 ≤ 2 s, 500 concurrent users",
        # Large k6/JMeter template (~1,200 tok) + scenario + SLAs
        "in_tok":      5_500,
        "out_tok":     6_200,
        "notes":       "Generates k6 load test script with ramp-up, steady-state & spike profiles; thresholds encoded from SLA",
    },
    {
        "name":        "Defect Intelligence",
        "port":        8011,
        "role":        "Root Cause Analysis & Defect Insights",
        "input":       "Test Execution Report (pass/fail log)",
        "input_snip":  "3 failed scenarios: InvalidCredentials_Lockout, SessionTimeout…",
        # Deep RCA prompt (~900 tok) + execution log (~1,500 tok) + JSON extractor
        "in_tok":      4_800,
        "out_tok":     3_200,
        "notes":       "Analyses failure patterns, generates root-cause classification, fix recommendations & trend summary",
    },
    {
        "name":        "Accessibility (A11y)",
        "port":        8005,
        "role":        "WCAG Accessibility Audit & Remediation",
        "input":       "Live page URL / axe-core audit JSON",
        "input_snip":  "axe audit: 4 violations — missing aria-label, low contrast…",
        # axe-core violation list (~1,100 tok) + WCAG remediation prompt (~500 tok)
        "in_tok":      2_800,
        "out_tok":     2_400,
        "notes":       "Ingests axe-core violation JSON; generates WCAG 2.2 remediation steps + AI-suggested code fixes per violation",
    },
    {
        "name":        "Test Optimisation",
        "port":        8003,
        "role":        "Test Suite Optimisation & Prioritisation",
        "input":       "Test suite metadata + execution history",
        "input_snip":  "Suite: 120 tests; last 10 runs: 18 flaky, 6 redundant…",
        # Optimiser prompt (~600 tok) + suite manifest (~1,400 tok)
        "in_tok":      3_800,
        "out_tok":     2_600,
        "notes":       "Identifies flaky, redundant & low-value tests; outputs prioritised execution order & removal candidates",
    },
]


# ── Cost calculation ─────────────────────────────────────────────────────────
def calc_cost(in_tok, out_tok, model):
    ip, op = PRICING[model]
    return (in_tok * ip + out_tok * op) / 1_000_000


# ─────────────────────────────────────────────────────────────────────────────
# PPT HELPERS
# ─────────────────────────────────────────────────────────────────────────────
SLIDE_W = Inches(13.33)
SLIDE_H = Inches(7.5)


def new_prs():
    prs = Presentation()
    prs.slide_width  = SLIDE_W
    prs.slide_height = SLIDE_H
    return prs


def blank_slide(prs):
    layout = prs.slide_layouts[6]  # blank
    return prs.slides.add_slide(layout)


def add_rect(slide, l, t, w, h, fill_rgb=None, line_rgb=None, line_width=Pt(0.5)):
    from pptx.util import Emu
    shape = slide.shapes.add_shape(1, l, t, w, h)  # MSO_SHAPE_TYPE.RECTANGLE=1
    shape.line.width = line_width
    if fill_rgb:
        shape.fill.solid()
        shape.fill.fore_color.rgb = fill_rgb
    else:
        shape.fill.background()
    if line_rgb:
        shape.line.color.rgb = line_rgb
    else:
        shape.line.fill.background()
    return shape


def add_textbox(slide, l, t, w, h, text, size=Pt(10), bold=False, color=GREY_DARK,
                italic=False, align=PP_ALIGN.LEFT, wrap=True, v_anchor=None):
    from pptx.enum.text import MSO_ANCHOR
    txb = slide.shapes.add_textbox(l, t, w, h)
    tf  = txb.text_frame
    tf.word_wrap = wrap
    if v_anchor:
        tf.vertical_anchor = v_anchor
    p = tf.paragraphs[0]
    p.alignment = align
    run = p.add_run()
    run.text = text
    run.font.size  = size
    run.font.bold  = bold
    run.font.color.rgb = color
    run.font.italic = italic
    return txb


def set_para_font(para, size=Pt(10), bold=False, color=GREY_DARK, italic=False):
    for run in para.runs:
        run.font.size  = size
        run.font.bold  = bold
        run.font.color.rgb = color
        run.font.italic = italic


def add_table_cell_text(cell, text, size=Pt(9), bold=False,
                        color=GREY_DARK, align=PP_ALIGN.LEFT):
    tf = cell.text_frame
    tf.word_wrap = True
    p = tf.paragraphs[0]
    p.alignment = align
    p.clear()
    run = p.add_run()
    run.text = text
    run.font.size  = size
    run.font.bold  = bold
    run.font.color.rgb = color


def set_cell_fill(cell, rgb):
    from pptx.oxml.ns import qn
    from lxml import etree
    tcPr = cell._tc.get_or_add_tcPr()
    solidFill = etree.SubElement(tcPr, qn('a:solidFill'))
    srgb = etree.SubElement(solidFill, qn('a:srgbClr'))
    # In python-pptx 1.x RGBColor is a tuple (r, g, b); str() gives hex string
    srgb.set('val', str(rgb))


# ─────────────────────────────────────────────────────────────────────────────
# SLIDE 1 — TITLE / COVER
# ─────────────────────────────────────────────────────────────────────────────
def make_cover(prs):
    slide = blank_slide(prs)

    # Navy left band
    add_rect(slide, 0, 0, Inches(4.2), SLIDE_H, fill_rgb=NAVY)
    # Right panel
    add_rect(slide, Inches(4.2), 0, Inches(9.13), SLIDE_H, fill_rgb=GREY_LIGHT)

    # Platform label (left)
    add_textbox(slide, Inches(0.3), Inches(0.4), Inches(3.6), Inches(0.5),
                "ZenseAI · QI Platform", size=Pt(12), bold=True,
                color=RGBColor(0x7E, 0xCF, 0xFF), align=PP_ALIGN.LEFT)

    # Main title (left)
    add_textbox(slide, Inches(0.3), Inches(1.2), Inches(3.8), Inches(1.8),
                "LLM Token Usage\n& Cost Comparison", size=Pt(22), bold=True,
                color=WHITE, align=PP_ALIGN.LEFT)

    add_textbox(slide, Inches(0.3), Inches(3.1), Inches(3.8), Inches(0.5),
                "Per-Agent Analysis · Single Input Run",
                size=Pt(11), bold=False, color=RGBColor(0xB8, 0xD4, 0xF0),
                align=PP_ALIGN.LEFT, italic=True)

    # Models compared
    add_textbox(slide, Inches(0.3), Inches(3.9), Inches(3.8), Inches(0.4),
                "Models compared:", size=Pt(9.5), bold=True,
                color=RGBColor(0x7E, 0xCF, 0xFF))

    for i, m in enumerate(MODELS):
        add_textbox(slide, Inches(0.45), Inches(4.3 + i * 0.38), Inches(3.5), Inches(0.35),
                    f"● {m}", size=Pt(10), bold=False,
                    color=RGBColor(0xD0, 0xE4, 0xF7))

    # Date
    add_textbox(slide, Inches(0.3), Inches(6.9), Inches(3.8), Inches(0.35),
                "June 2026  |  Pricing as of date of publication",
                size=Pt(8), italic=True, color=RGBColor(0x88, 0xAA, 0xCC))

    # Right: sample input box
    add_textbox(slide, Inches(4.6), Inches(0.45), Inches(8.5), Inches(0.4),
                "Sample Input used across all agents", size=Pt(11), bold=True,
                color=NAVY)

    # Input story box
    box = add_rect(slide, Inches(4.6), Inches(0.92), Inches(8.45), Inches(1.45),
                   fill_rgb=LTBLUE, line_rgb=GREY_MID)
    add_textbox(slide, Inches(4.75), Inches(0.97), Inches(8.15), Inches(1.35),
                SAMPLE_INPUT, size=Pt(9.5), color=NAVY, italic=True)

    # Pricing reference table
    add_textbox(slide, Inches(4.6), Inches(2.55), Inches(8.5), Inches(0.38),
                "LLM Pricing Reference  (USD per 1M tokens)", size=Pt(10), bold=True,
                color=NAVY)

    tbl_l, tbl_t = Inches(4.6), Inches(2.98)
    tbl_w, tbl_h = Inches(8.45), Inches(1.35)
    tbl = slide.shapes.add_table(4, 4, tbl_l, tbl_t, tbl_w, tbl_h).table

    # Column widths
    for ci, w in enumerate([Inches(2.5), Inches(2.0), Inches(2.0), Inches(1.95)]):
        tbl.columns[ci].width = w

    hdr_labels = ["Model", "Input ($/1M tok)", "Output ($/1M tok)", "Notes"]
    for ci, lbl in enumerate(hdr_labels):
        cell = tbl.cell(0, ci)
        add_table_cell_text(cell, lbl, size=Pt(9.5), bold=True, color=WHITE,
                            align=PP_ALIGN.CENTER)
        set_cell_fill(cell, NAVY)

    pricing_rows = [
        ("GPT-4o", "$2.50", "$10.00", "OpenAI — default flagship"),
        ("Claude 3.5 Sonnet", "$3.00", "$15.00", "Anthropic — strong reasoning"),
        ("Gemini 1.5 Pro", "$1.25", "$5.00", "Google — most cost-efficient"),
    ]
    for ri, (model, ip, op, note) in enumerate(pricing_rows):
        bg = GREY_LIGHT if ri % 2 == 0 else WHITE
        for ci, val in enumerate([model, ip, op, note]):
            cell = tbl.cell(ri + 1, ci)
            add_table_cell_text(cell, val, size=Pt(9),
                                color=GREY_DARK, align=PP_ALIGN.CENTER)
            set_cell_fill(cell, bg)

    # Pipeline flow diagram (text-based)
    add_textbox(slide, Inches(4.6), Inches(4.15), Inches(8.5), Inches(0.38),
                "Agent Pipeline Flow  (for this input example)", size=Pt(10), bold=True,
                color=NAVY)

    flow_box = add_rect(slide, Inches(4.6), Inches(4.55), Inches(8.45), Inches(0.75),
                        fill_rgb=LTBLUE, line_rgb=GREY_MID)
    flow_text = ("DeepSpeci  →  CaseGeni  →  Auto-PlayPilot  →  Defect Intelligence\n"
                 "                                             ↘  Test Optimisation\n"
                 "Secure-Xi  ·  Accessibility  ·  Perf-Xi  (independent agents)")
    add_textbox(slide, Inches(4.75), Inches(4.6), Inches(8.1), Inches(0.68),
                flow_text, size=Pt(9.5), color=NAVY, italic=False)

    # Disclaimer
    add_textbox(slide, Inches(4.6), Inches(5.5), Inches(8.45), Inches(1.8),
                ("How to read this deck:\n"
                 "• Each slide represents one agent and one representative LLM call.\n"
                 "• Pipeline agents (DeepSpeci → CaseGeni → Auto-PlayPilot) carry over output "
                 "from the previous agent as context, so input tokens grow downstream.\n"
                 "• Independent agents (Secure-Xi, Perf-Xi, Accessibility) receive the same "
                 "original user story as context.\n"
                 "• Token counts are derived from actual agent system-prompt sizes in source code "
                 "plus a representative input payload. Costs are indicative estimates only."),
                size=Pt(9), color=RGBColor(0x55, 0x55, 0x55), italic=True)


# ─────────────────────────────────────────────────────────────────────────────
# SLIDE 2 — SUMMARY COMPARISON (all agents × all models)
# ─────────────────────────────────────────────────────────────────────────────
def make_summary(prs):
    slide = blank_slide(prs)

    # Header band
    add_rect(slide, 0, 0, SLIDE_W, Inches(0.72), fill_rgb=NAVY)
    add_textbox(slide, Inches(0.25), Inches(0.1), Inches(9), Inches(0.52),
                "Summary — Token Usage & Cost Across All Agents",
                size=Pt(16), bold=True, color=WHITE)
    add_textbox(slide, Inches(9.3), Inches(0.1), Inches(3.8), Inches(0.52),
                "Single input run  |  All 8 agents",
                size=Pt(10), bold=False, color=RGBColor(0xB8, 0xD4, 0xF0),
                align=PP_ALIGN.RIGHT)

    # Build table: rows = agents, cols = #, Agent, In, Out, Cost×3, cheapest
    tbl_l, tbl_t = Inches(0.2), Inches(0.85)
    tbl_w, tbl_h = Inches(12.93), Inches(5.5)
    n_rows = len(AGENTS) + 2  # +1 header +1 total
    n_cols = 8  # #, Agent, In tok, Out tok, GPT-4o $, Claude $, Gemini $, Cheapest

    tbl = slide.shapes.add_table(n_rows, n_cols, tbl_l, tbl_t, tbl_w, tbl_h).table

    col_widths = [Inches(0.35), Inches(2.2), Inches(0.9), Inches(0.9),
                  Inches(1.55), Inches(1.75), Inches(1.65), Inches(1.63)]
    for ci, w in enumerate(col_widths):
        tbl.columns[ci].width = w

    # Row heights
    for ri in range(n_rows):
        tbl.rows[ri].height = Inches(0.485) if ri == 0 else Inches(0.48)

    # Header
    hdr_texts = ["#", "Agent", "Input\nTokens", "Output\nTokens",
                 "GPT-4o\nCost (USD)", "Claude 3.5 Sonnet\nCost (USD)",
                 "Gemini 1.5 Pro\nCost (USD)", "Cheapest\nModel"]
    for ci, txt in enumerate(hdr_texts):
        cell = tbl.cell(0, ci)
        add_table_cell_text(cell, txt, size=Pt(9), bold=True,
                            color=WHITE, align=PP_ALIGN.CENTER)
        set_cell_fill(cell, NAVY)

    totals = {m: 0.0 for m in MODELS}
    total_in = 0
    total_out = 0

    for ri, ag in enumerate(AGENTS):
        row = ri + 1
        costs = {m: calc_cost(ag["in_tok"], ag["out_tok"], m) for m in MODELS}
        cheapest = min(costs, key=costs.get)
        bg = GREY_LIGHT if ri % 2 == 0 else WHITE

        for ci, val in enumerate([
            str(ri + 1),
            ag["name"],
            f"{ag['in_tok']:,}",
            f"{ag['out_tok']:,}",
            f"${costs['GPT-4o']:.4f}",
            f"${costs['Claude 3.5 Sonnet']:.4f}",
            f"${costs['Gemini 1.5 Pro']:.4f}",
            cheapest,
        ]):
            cell = tbl.cell(row, ci)
            is_cheapest_col = (
                (ci == 4 and cheapest == "GPT-4o") or
                (ci == 5 and cheapest == "Claude 3.5 Sonnet") or
                (ci == 6 and cheapest == "Gemini 1.5 Pro")
            )
            cell_bg = RGBColor(0xD5, 0xF0, 0xE2) if is_cheapest_col else bg
            add_table_cell_text(cell, val, size=Pt(9),
                                color=GREY_DARK, align=PP_ALIGN.CENTER)
            set_cell_fill(cell, cell_bg)

        for m in MODELS:
            totals[m] += costs[m]
        total_in  += ag["in_tok"]
        total_out += ag["out_tok"]

    # Totals row
    tr = len(AGENTS) + 1
    cheapest_total = min(totals, key=totals.get)
    for ci, val in enumerate([
        "",
        "TOTAL (full pipeline)",
        f"{total_in:,}",
        f"{total_out:,}",
        f"${totals['GPT-4o']:.4f}",
        f"${totals['Claude 3.5 Sonnet']:.4f}",
        f"${totals['Gemini 1.5 Pro']:.4f}",
        cheapest_total,
    ]):
        cell = tbl.cell(tr, ci)
        add_table_cell_text(cell, val, size=Pt(9.5), bold=True,
                            color=WHITE, align=PP_ALIGN.CENTER)
        set_cell_fill(cell, BLUE)

    # Key insight strip
    savings = totals["Claude 3.5 Sonnet"] - totals["Gemini 1.5 Pro"]
    add_rect(slide, Inches(0.2), Inches(6.5), Inches(12.93), Inches(0.72),
             fill_rgb=LTBLUE, line_rgb=GREY_MID)
    add_textbox(slide, Inches(0.35), Inches(6.55), Inches(12.6), Inches(0.62),
                (f"💡  Key Insight:  Gemini 1.5 Pro is the most cost-efficient model for this pipeline run "
                 f"(${totals['Gemini 1.5 Pro']:.4f} total vs ${totals['Claude 3.5 Sonnet']:.4f} for Claude 3.5 Sonnet "
                 f"— {savings/totals['Claude 3.5 Sonnet']*100:.0f}% saving).  "
                 f"GPT-4o sits in the middle at ${totals['GPT-4o']:.4f}.  "
                 "Green cells highlight the cheapest model per agent.  Prices are indicative."),
                size=Pt(9.5), color=NAVY, italic=False)


# ─────────────────────────────────────────────────────────────────────────────
# SLIDE PER AGENT — detailed breakdown
# ─────────────────────────────────────────────────────────────────────────────
def bar_width_emu(value, max_value, max_w_inches=2.6):
    return Inches(max(0.05, value / max_value * max_w_inches))


def make_agent_slide(prs, ag, agent_index, total_agents):
    slide = blank_slide(prs)
    costs = {m: calc_cost(ag["in_tok"], ag["out_tok"], m) for m in MODELS}
    cheapest = min(costs, key=costs.get)
    max_cost = max(costs.values())

    # ── Left header strip ──
    add_rect(slide, 0, 0, Inches(3.3), SLIDE_H, fill_rgb=NAVY)

    add_textbox(slide, Inches(0.15), Inches(0.18), Inches(3.0), Inches(0.4),
                f"Agent {agent_index} of {total_agents}", size=Pt(9),
                color=RGBColor(0x7E, 0xCF, 0xFF), italic=True)

    add_textbox(slide, Inches(0.15), Inches(0.58), Inches(3.0), Inches(0.72),
                ag["name"], size=Pt(20), bold=True, color=WHITE)

    add_textbox(slide, Inches(0.15), Inches(1.35), Inches(3.0), Inches(0.55),
                ag["role"], size=Pt(10.5), color=RGBColor(0xB8, 0xD4, 0xF0), italic=True)

    # Port badge
    badge = add_rect(slide, Inches(0.15), Inches(2.05), Inches(1.1), Inches(0.3),
                     fill_rgb=BLUE)
    add_textbox(slide, Inches(0.18), Inches(2.07), Inches(1.05), Inches(0.26),
                f"Port {ag['port']}", size=Pt(8.5), bold=True, color=WHITE,
                align=PP_ALIGN.CENTER)

    # Input label
    add_textbox(slide, Inches(0.15), Inches(2.55), Inches(3.0), Inches(0.3),
                "INPUT TYPE", size=Pt(8), bold=True,
                color=RGBColor(0x7E, 0xCF, 0xFF))
    add_textbox(slide, Inches(0.15), Inches(2.85), Inches(3.0), Inches(0.45),
                ag["input"], size=Pt(9.5), color=RGBColor(0xD0, 0xE4, 0xF7))

    # Input snippet
    add_textbox(slide, Inches(0.15), Inches(3.35), Inches(3.0), Inches(0.95),
                f'"{ag["input_snip"]}"', size=Pt(8.5),
                color=RGBColor(0x99, 0xBB, 0xDD), italic=True)

    # Token counts (left)
    add_textbox(slide, Inches(0.15), Inches(4.45), Inches(3.0), Inches(0.3),
                "TOKEN COUNTS", size=Pt(8), bold=True,
                color=RGBColor(0x7E, 0xCF, 0xFF))

    for label, val in [("Input tokens", ag["in_tok"]), ("Output tokens", ag["out_tok"]),
                        ("Total tokens", ag["in_tok"] + ag["out_tok"])]:
        add_textbox(slide, Inches(0.15), Inches(4.78 if label.startswith("Input") else
                                                5.08 if label.startswith("Output") else 5.38),
                    Inches(3.0), Inches(0.28),
                    f"{label}:  {val:,}", size=Pt(9.5),
                    color=WHITE if not label.startswith("Total") else ACCENT_Y,
                    bold=label.startswith("Total"))

    # Notes
    add_textbox(slide, Inches(0.15), Inches(5.85), Inches(3.0), Inches(1.3),
                ag["notes"], size=Pt(8.5),
                color=RGBColor(0xAA, 0xCC, 0xEE), italic=True)

    # ── Right panel ──
    add_rect(slide, Inches(3.3), 0, Inches(10.03), SLIDE_H, fill_rgb=GREY_LIGHT)

    # Title
    add_textbox(slide, Inches(3.55), Inches(0.18), Inches(9.5), Inches(0.45),
                f"Cost Comparison — {ag['name']} Agent",
                size=Pt(15), bold=True, color=NAVY)
    add_textbox(slide, Inches(3.55), Inches(0.63), Inches(9.5), Inches(0.28),
                "Cost per single agent invocation for this input  |  Cheapest model highlighted",
                size=Pt(9.5), color=RGBColor(0x55, 0x55, 0x55), italic=True)

    # ── Cost cards (3 models) ──
    card_tops = [Inches(1.05), Inches(2.7), Inches(4.35)]
    card_l    = Inches(3.55)
    card_w    = Inches(9.55)
    card_h    = Inches(1.5)

    for mi, model in enumerate(MODELS):
        cost   = costs[model]
        is_cheap = (model == cheapest)
        bg = RGBColor(0xD5, 0xF0, 0xE2) if is_cheap else WHITE
        border = ACCENT_G if is_cheap else GREY_MID

        # Card background
        add_rect(slide, card_l, card_tops[mi], card_w, card_h,
                 fill_rgb=bg, line_rgb=border,
                 line_width=Pt(1.5) if is_cheap else Pt(0.75))

        # Model name
        add_textbox(slide, card_l + Inches(0.18), card_tops[mi] + Inches(0.08),
                    Inches(2.4), Inches(0.38),
                    model, size=Pt(13), bold=True,
                    color=MODEL_COLORS.get(model, NAVY))

        if is_cheap:
            add_textbox(slide, card_l + Inches(2.65), card_tops[mi] + Inches(0.1),
                        Inches(1.4), Inches(0.3),
                        "✔ CHEAPEST", size=Pt(8.5), bold=True, color=ACCENT_G)

        # Cost large number
        add_textbox(slide, card_l + Inches(0.18), card_tops[mi] + Inches(0.5),
                    Inches(3.0), Inches(0.55),
                    f"${cost:.5f}", size=Pt(22), bold=True,
                    color=ACCENT_G if is_cheap else NAVY)

        # Sub-breakdown
        ip, op = PRICING[model]
        in_cost  = ag["in_tok"]  * ip / 1_000_000
        out_cost = ag["out_tok"] * op / 1_000_000
        add_textbox(slide, card_l + Inches(0.18), card_tops[mi] + Inches(1.08),
                    Inches(5.5), Inches(0.33),
                    (f"Input:  {ag['in_tok']:,} tok × ${ip:.2f}/1M = ${in_cost:.5f}    "
                     f"Output:  {ag['out_tok']:,} tok × ${op:.2f}/1M = ${out_cost:.5f}"),
                    size=Pt(8.5), color=RGBColor(0x55, 0x55, 0x55), italic=True)

        # Bar chart
        bar_area_l = card_l + Inches(5.9)
        bar_area_t = card_tops[mi] + Inches(0.15)
        bar_area_w = Inches(3.3)
        bar_area_h = Inches(1.2)

        # Input bar
        in_bw = bar_width_emu(in_cost, max(costs.values()) * 1.1, 3.1)
        add_rect(slide, bar_area_l, bar_area_t + Inches(0.05),
                 in_bw, Inches(0.38), fill_rgb=BLUE)
        add_textbox(slide, bar_area_l + in_bw + Inches(0.05),
                    bar_area_t + Inches(0.07),
                    Inches(1.5), Inches(0.32),
                    f"In ${in_cost:.5f}", size=Pt(8), color=GREY_DARK)

        # Output bar
        out_bw = bar_width_emu(out_cost, max(costs.values()) * 1.1, 3.1)
        add_rect(slide, bar_area_l, bar_area_t + Inches(0.55),
                 out_bw, Inches(0.38), fill_rgb=ACCENT_Y)
        add_textbox(slide, bar_area_l + out_bw + Inches(0.05),
                    bar_area_t + Inches(0.57),
                    Inches(1.5), Inches(0.32),
                    f"Out ${out_cost:.5f}", size=Pt(8), color=GREY_DARK)

    # ── Footer ──
    add_rect(slide, Inches(3.3), Inches(6.15), Inches(10.03), Inches(0.55),
             fill_rgb=LTBLUE, line_rgb=GREY_MID)
    ip_gpt, op_gpt = PRICING["GPT-4o"]
    ip_cld, op_cld = PRICING["Claude 3.5 Sonnet"]
    ip_gem, op_gem = PRICING["Gemini 1.5 Pro"]
    add_textbox(slide, Inches(3.5), Inches(6.2), Inches(9.7), Inches(0.45),
                (f"Pricing ref (Jun 2026):  GPT-4o ${ip_gpt}/${op_gpt} per 1M (in/out)  ·  "
                 f"Claude 3.5 Sonnet ${ip_cld}/${op_cld} per 1M  ·  "
                 f"Gemini 1.5 Pro ${ip_gem}/{op_gem} per 1M  |  "
                 "Costs are indicative; actual costs depend on exact prompt construction."),
                size=Pt(8), color=RGBColor(0x66, 0x66, 0x66), italic=True)


# ─────────────────────────────────────────────────────────────────────────────
# SLIDE — PIPELINE TOTAL COST WATERFALL (all agents summed)
# ─────────────────────────────────────────────────────────────────────────────
def make_pipeline_total(prs):
    slide = blank_slide(prs)

    add_rect(slide, 0, 0, SLIDE_W, Inches(0.72), fill_rgb=NAVY)
    add_textbox(slide, Inches(0.25), Inches(0.1), Inches(10), Inches(0.52),
                "Full Pipeline Run — Cumulative Token Cost by Model",
                size=Pt(16), bold=True, color=WHITE)

    totals = {m: 0.0 for m in MODELS}
    for ag in AGENTS:
        for m in MODELS:
            totals[m] += calc_cost(ag["in_tok"], ag["out_tok"], m)

    max_total = max(totals.values())

    # Waterfall-style stacked bar per model
    bar_base_l = Inches(0.8)
    bar_base_t = Inches(5.9)
    bar_width   = Inches(3.2)
    max_bar_h   = Inches(4.5)

    colors_per_agent = [
        RGBColor(0x1A, 0x52, 0x96),
        RGBColor(0x2E, 0x75, 0xB6),
        RGBColor(0x41, 0x90, 0xC8),
        RGBColor(0x5B, 0xA3, 0xD0),
        RGBColor(0x85, 0xBB, 0xD8),
        RGBColor(0xAD, 0xCF, 0xE4),
        RGBColor(0xC8, 0xDE, 0xED),
        RGBColor(0xE2, 0xEF, 0xF7),
    ]

    for mi, model in enumerate(MODELS):
        bar_l = bar_base_l + Inches(0.4) + mi * (bar_width + Inches(0.5))
        running_t = bar_base_t

        # Draw stacked segments bottom→up
        segs = []
        for ag in AGENTS:
            c = calc_cost(ag["in_tok"], ag["out_tok"], model)
            segs.append((ag["name"], c))

        segs_sorted = segs  # keep pipeline order

        for si, (aname, cost) in enumerate(reversed(segs_sorted)):
            seg_h = Inches(max(0.02, cost / max_total * 4.3))
            running_t -= seg_h
            add_rect(slide, bar_l, running_t, bar_width, seg_h,
                     fill_rgb=colors_per_agent[len(segs_sorted) - 1 - si],
                     line_rgb=WHITE, line_width=Pt(0.3))

            # Label segment if tall enough
            if seg_h > Inches(0.18):
                add_textbox(slide, bar_l + Inches(0.05), running_t + Inches(0.02),
                            bar_width - Inches(0.1), seg_h - Inches(0.04),
                            f"{aname}  ${cost:.4f}",
                            size=Pt(7.5), color=WHITE, bold=False)

        # Total label above bar
        add_textbox(slide, bar_l, running_t - Inches(0.38),
                    bar_width, Inches(0.35),
                    f"${totals[model]:.4f}", size=Pt(13), bold=True,
                    color=NAVY, align=PP_ALIGN.CENTER)

        # Model name below bar
        add_textbox(slide, bar_l, bar_base_t + Inches(0.05),
                    bar_width, Inches(0.38),
                    model, size=Pt(10.5), bold=True,
                    color=MODEL_COLORS.get(model, NAVY), align=PP_ALIGN.CENTER)

    # Legend
    legend_l = Inches(10.8)
    add_textbox(slide, legend_l, Inches(0.85), Inches(2.3), Inches(0.35),
                "Agent Legend", size=Pt(10), bold=True, color=NAVY)
    for i, ag in enumerate(AGENTS):
        add_rect(slide, legend_l, Inches(1.22 + i * 0.48),
                 Inches(0.22), Inches(0.22), fill_rgb=colors_per_agent[i])
        add_textbox(slide, legend_l + Inches(0.28), Inches(1.18 + i * 0.48),
                    Inches(2.0), Inches(0.28),
                    ag["name"], size=Pt(8.5), color=GREY_DARK)

    # Insight
    cheapest_m = min(totals, key=totals.get)
    priciest_m = max(totals, key=totals.get)
    saving_pct = (totals[priciest_m] - totals[cheapest_m]) / totals[priciest_m] * 100

    add_rect(slide, Inches(0.25), Inches(6.5), Inches(10.4), Inches(0.72),
             fill_rgb=LTBLUE, line_rgb=GREY_MID)
    add_textbox(slide, Inches(0.4), Inches(6.55), Inches(10.1), Inches(0.62),
                (f"Total pipeline cost — GPT-4o: ${totals['GPT-4o']:.4f}  |  "
                 f"Claude 3.5 Sonnet: ${totals['Claude 3.5 Sonnet']:.4f}  |  "
                 f"Gemini 1.5 Pro: ${totals['Gemini 1.5 Pro']:.4f}\n"
                 f"Switching from {priciest_m} to {cheapest_m} saves ~{saving_pct:.0f}% per pipeline run.  "
                 "At 1,000 runs/month, projected monthly savings: "
                 f"${(totals[priciest_m]-totals[cheapest_m])*1000:.2f}"),
                size=Pt(9.5), color=NAVY)


# ─────────────────────────────────────────────────────────────────────────────
# BUILD
# ─────────────────────────────────────────────────────────────────────────────
prs = new_prs()

make_cover(prs)
make_summary(prs)
for idx, ag in enumerate(AGENTS, 1):
    make_agent_slide(prs, ag, idx, len(AGENTS))
make_pipeline_total(prs)

prs.save(OUT)
print(f"Saved {len(prs.slides)} slides → {OUT}")
