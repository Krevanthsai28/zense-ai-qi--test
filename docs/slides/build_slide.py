"""
Generate ZenseAI.QI Platform Advantages slide — styled to match the NFUM demo deck.

Design system extracted from ZenseAI.QI NFUM - Demo V2.0.pptx:
  Background : #0A2463  (dark navy — matches the cover slide)
  Gold accent : #FFD700
  Blue accent : #3E92CC
  Heading font: Montserrat (bold)
  Body font   : Open Sans
  Card bg     : slightly lighter navy #0E2D6E
  Card border : #1B3875
  Per-card unique accent colour for top stripe + icon box
"""
from pptx import Presentation
from pptx.util import Inches, Pt, Emu
from pptx.dml.color import RGBColor
from pptx.enum.text import PP_ALIGN
import os

# ── Colour helpers ───────────────────────────────────────────────────────────
def rgb(h):
    h = h.lstrip('#')
    return RGBColor(int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16))

def add_rect(slide, x, y, w, h, fill=None, line=None, line_w=None):
    shape = slide.shapes.add_shape(1, Inches(x), Inches(y), Inches(w), Inches(h))
    if fill:
        shape.fill.solid()
        shape.fill.fore_color.rgb = rgb(fill)
    else:
        shape.fill.background()
    if line:
        shape.line.color.rgb = rgb(line)
        if line_w:
            shape.line.width = Pt(line_w)
    else:
        shape.line.fill.background()
    return shape

def add_text(slide, text, x, y, w, h, size, bold=False, color='#FFFFFF',
             align=PP_ALIGN.LEFT, font='Montserrat', wrap=True):
    tb = slide.shapes.add_textbox(Inches(x), Inches(y), Inches(w), Inches(h))
    tb.word_wrap = wrap
    tf = tb.text_frame
    tf.word_wrap = wrap
    p = tf.paragraphs[0]
    p.alignment = align
    run = p.add_run()
    run.text = text
    run.font.size = Pt(size)
    run.font.bold = bold
    run.font.color.rgb = rgb(color)
    run.font.name = font
    return tb

def add_multirun(slide, runs, x, y, w, h, align=PP_ALIGN.LEFT, wrap=True):
    """runs = list of (text, size, bold, color, font)"""
    tb = slide.shapes.add_textbox(Inches(x), Inches(y), Inches(w), Inches(h))
    tb.word_wrap = wrap
    tf = tb.text_frame
    tf.word_wrap = wrap
    p = tf.paragraphs[0]
    p.alignment = align
    for (text, size, bold, color, font) in runs:
        run = p.add_run()
        run.text = text
        run.font.size = Pt(size)
        run.font.bold = bold
        run.font.color.rgb = rgb(color)
        run.font.name = font
    return tb

# ── Presentation setup ───────────────────────────────────────────────────────
prs = Presentation()
prs.slide_width  = Inches(13.33)
prs.slide_height = Inches(7.5)

slide = prs.slides.add_slide(prs.slide_layouts[6])   # blank

# ══════════════════════════════════════════════════════════════════════════════
# BACKGROUND — dark navy matching the NFUM cover slide
# ══════════════════════════════════════════════════════════════════════════════
add_rect(slide, 0, 0, 13.33, 7.5, fill='#0A2463')

# Subtle inner glow panel (slightly lighter, left-biased)
add_rect(slide, 0, 0, 7.0, 7.5, fill='#0D2B6A')

# ── Thin rainbow header bar (matches every content slide in the NFUM deck) ──
RAINBOW = [
    (0.000, '#3B82F6'),   # blue
    (0.555, '#8B5CF6'),   # violet
    (1.111, '#EC4899'),   # pink
    (1.666, '#F59E0B'),   # amber
    (2.222, '#10B981'),   # emerald
    (2.777, '#06B6D4'),   # cyan
    (3.332, '#6366F1'),   # indigo
    (3.888, '#F87171'),   # rose
    (4.443, '#34D399'),   # teal
    (4.999, '#A78BFA'),   # purple
    (5.555, '#FB923C'),   # orange
    (6.110, '#60A5FA'),   # sky
    (6.665, '#FFD700'),   # gold
    (7.220, '#F472B6'),   # hot-pink
    (7.775, '#4ADE80'),   # green
    (8.330, '#38BDF8'),   # light-blue
    (8.885, '#C084FC'),   # lavender
    (9.440, '#FCD34D'),   # yellow
    (9.995, '#86EFAC'),   # mint
    (10.550, '#F9A8D4'),  # blush
    (11.105, '#93C5FD'),  # periwinkle
    (11.660, '#6EE7B7'),  # seafoam
    (12.215, '#FDE68A'),  # cream
    (12.770, '#E879F9'),  # magenta
]
seg_w = 13.33 / len(RAINBOW)
for i, (_, col) in enumerate(RAINBOW):
    add_rect(slide, i * seg_w, 0, seg_w + 0.01, 0.075, fill=col)

# ══════════════════════════════════════════════════════════════════════════════
# HEADER
# ══════════════════════════════════════════════════════════════════════════════
# Brand: "ZenseAI" white · "." gold · "QI" white  (Montserrat bold 16pt)
add_multirun(slide,
    [('ZenseAI', 16, True, '#FFFFFF', 'Montserrat'),
     ('.', 16, True, '#FFD700', 'Montserrat'),
     ('QI', 16, True, '#FFFFFF', 'Montserrat')],
    x=0.42, y=0.10, w=1.8, h=0.32)

# Slide title — centred
add_text(slide, 'Why ZenseAI.QI', 3.8, 0.08, 5.73, 0.40,
         size=24, bold=True, color='#FFFFFF', align=PP_ALIGN.CENTER,
         font='Montserrat')

# Subtitle — centred in #3E92CC (matches the NFUM brand blue)
add_text(slide, 'Platform Differentiators & Key Advantages',
         3.4, 0.46, 6.53, 0.24,
         size=9, bold=False, color='#3E92CC', align=PP_ALIGN.CENTER,
         font='Open Sans')

# Gold accent underline beneath title (matches the gold vertical bars in the deck)
add_rect(slide, 5.50, 0.68, 2.33, 0.022, fill='#FFD700')

# Confidential badge (top-right)
add_rect(slide, 11.7, 0.12, 1.3, 0.24, fill='#132D73', line='#1B3875', line_w=0.5)
add_text(slide, 'CONFIDENTIAL', 11.7, 0.12, 1.3, 0.24,
         size=6.5, bold=True, color='#3E92CC', align=PP_ALIGN.CENTER,
         font='Open Sans')

# ══════════════════════════════════════════════════════════════════════════════
# CARDS
# ══════════════════════════════════════════════════════════════════════════════
CARDS = [
    {
        'num': '01', 'label': 'RAG',
        'title': 'Adaptive RAG Layer',
        'desc':  'Built-in retrieval-augmented generation plugs into any domain — digital apps, Guidewire, insurance platforms — without rebuilding your knowledge foundation.',
        'accent': '#06B6D4',   # cyan
    },
    {
        'num': '02', 'label': 'LLM',
        'title': 'Bring Your LLM',
        'desc':  'Swap or combine providers — GitHub Copilot, Azure AI Foundry, OpenAI, Gemini — zero code change. Your model, your compliance boundary.',
        'accent': '#A78BFA',   # purple
    },
    {
        'num': '03', 'label': 'INT',
        'title': 'Ecosystem Integration',
        'desc':  'First-class connectors to Jira, Confluence, CI/CD, and test runners so agents operate inside your existing toolchain — not alongside it.',
        'accent': '#FB923C',   # orange
    },
    {
        'num': '04', 'label': 'KG',
        'title': 'Knowledge Graph & Traceability',
        'desc':  'Every requirement, test case, defect, and run is linked in a live graph — full traceability from story → test → defect → fix, always current.',
        'accent': '#34D399',   # green
    },
    {
        'num': '05', 'label': 'PPL',
        'title': 'Intelligent Pipelines',
        'desc':  'Dependency-aware orchestration — sequential where order matters, parallel where possible — with validation gates, audit trail, and one-click re-runs.',
        'accent': '#60A5FA',   # blue
    },
    {
        'num': '06', 'label': 'S2E',
        'title': 'Spec-to-Execution Flow',
        'desc':  'From raw requirements through AI-refined stories, generated test cases, and auto-executed Playwright scripts — one unbroken flow, zero manual handoffs.',
        'accent': '#F472B6',   # pink
    },
    {
        'num': '07', 'label': 'DI',
        'title': 'Predictive Defect Intelligence',
        'desc':  'ML models surface defect-prone areas before tests run — teams prioritise right coverage and catch regressions earlier in the cycle.',
        'accent': '#F87171',   # rose
    },
    {
        'num': '08', 'label': 'QD',
        'title': 'Built-in Quality Dimensions',
        'desc':  'Security, Accessibility, and Performance run as first-class agents — delivering multi-dimensional quality signals in every pipeline run.',
        'accent': '#FFD700',   # gold — the NFUM primary accent
    },
]

COLS = 4
ROWS = 2
MX   = 0.35     # horizontal outer margin
MY   = 0.78     # top margin (below header)
GX   = 0.13     # horizontal gap
GY   = 0.13     # vertical gap
FOOT = 0.26

avail_w = 13.33 - 2 * MX
avail_h = 7.5 - MY - FOOT - 0.05

cw = (avail_w - (COLS - 1) * GX) / COLS   # card width
ch = (avail_h - (ROWS - 1) * GY) / ROWS   # card height

for i, card in enumerate(CARDS):
    col = i % COLS
    row = i // COLS
    cx  = MX + col * (cw + GX)
    cy  = MY + row * (ch + GY)
    acc = card['accent']

    # ── Card body ──────────────────────────────────────────────────────────
    add_rect(slide, cx, cy, cw, ch, fill='#0E2D6E', line='#1B3875', line_w=0.4)

    # Coloured top stripe
    add_rect(slide, cx, cy, cw * 0.5, 0.028, fill=acc)

    # ── Number badge (muted, top-right) ────────────────────────────────────
    add_text(slide, card['num'],
             cx + cw - 0.34, cy + 0.05, 0.30, 0.17,
             size=7, bold=True, color='#1B3875',
             align=PP_ALIGN.RIGHT, font='Montserrat')

    # ── Accent icon box ────────────────────────────────────────────────────
    isz  = 0.28
    ix   = cx + 0.14
    iy   = cy + 0.11
    add_rect(slide, ix, iy, isz, isz, fill='#0A2463', line=acc, line_w=0.8)
    add_text(slide, card['label'],
             ix, iy + 0.04, isz, isz,
             size=7.5, bold=True, color=acc,
             align=PP_ALIGN.CENTER, font='Montserrat')

    # ── Card title (Montserrat bold, white — matches NFUM heading style) ──
    add_text(slide, card['title'],
             cx + 0.14, iy + isz + 0.07,
             cw - 0.28, 0.32,
             size=9, bold=True, color='#FFFFFF',
             font='Montserrat')

    # ── Gold divider line (matches the #FFD700 vertical bars in NFUM) ─────
    add_rect(slide, cx + 0.14, iy + isz + 0.38, cw - 0.28, 0.012, fill='#FFD700')

    # ── Description (Open Sans, #94A3B8 — matches body text in NFUM) ──────
    add_text(slide, card['desc'],
             cx + 0.14, iy + isz + 0.42,
             cw - 0.28, ch - (iy - cy) - isz - 0.50,
             size=7.5, bold=False, color='#94A3B8',
             font='Open Sans', wrap=True)

# ══════════════════════════════════════════════════════════════════════════════
# FOOTER  (matches "Platform for Intelligent Testing | June 2026" footer)
# ══════════════════════════════════════════════════════════════════════════════
fy = 7.5 - FOOT + 0.02
add_rect(slide, 0, fy - 0.01, 13.33, 0.012, fill='#1B3875')

add_text(slide, 'ZenseAI.QI Platform  |  Confidential & Proprietary',
         0.42, fy + 0.02, 7.0, 0.22,
         size=7.5, bold=True, color='#8FA4C9', font='Open Sans')

add_text(slide, 'June 2026',
         10.5, fy + 0.02, 2.5, 0.22,
         size=7.5, bold=True, color='#FFFFFF',
         align=PP_ALIGN.RIGHT, font='Open Sans')

# ── Save ──────────────────────────────────────────────────────────────────────
out_path = os.path.join(os.path.dirname(__file__), 'ZenseAI_QI_Platform_Advantages.pptx')
prs.save(out_path)
print(f"Saved: {out_path}")
