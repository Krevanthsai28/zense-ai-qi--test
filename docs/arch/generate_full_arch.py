#!/usr/bin/env python3
"""
ZenseAI.QI Complete Architecture Diagram
Shows data flow, agent connections, standalone and pipeline modes
"""

import matplotlib.pyplot as plt
import matplotlib.patches as mpatches
from matplotlib.patches import FancyBboxPatch, FancyArrowPatch, ConnectionPatch
import matplotlib.patheffects as path_effects
import numpy as np

# Create figure
fig, ax = plt.subplots(1, 1, figsize=(24, 18), facecolor='#0f172a')
ax.set_facecolor('#0f172a')
ax.set_xlim(0, 24)
ax.set_ylim(0, 18)
ax.axis('off')

# Color palette
colors = {
    'frontend': '#6366f1',
    'pipeline_agent': '#10b981',
    'standalone_agent': '#0ea5e9',
    'shared_agent': '#8b5cf6',
    'database': '#ef4444',
    'external': '#f59e0b',
    'storage': '#ec4899',
    'layer_bg': '#1e293b',
    'text': '#f8fafc',
    'text_muted': '#94a3b8',
    'arrow_pipeline': '#22c55e',
    'arrow_standalone': '#3b82f6',
    'arrow_data': '#f97316',
    'arrow_kb': '#a855f7',
}

def draw_box(x, y, w, h, color, label, sublabel=None, port=None, badge=None):
    """Draw a component box"""
    box = FancyBboxPatch((x, y), w, h, 
                          boxstyle="round,pad=0.02,rounding_size=0.12",
                          facecolor=color, edgecolor='white', linewidth=1.5, alpha=0.95)
    ax.add_patch(box)
    
    text_y = y + h/2 + (0.12 if sublabel else 0)
    ax.text(x + w/2, text_y, label, ha='center', va='center', 
            fontsize=9, fontweight='bold', color='white')
    
    if sublabel:
        ax.text(x + w/2, y + h/2 - 0.18, sublabel, ha='center', va='center', 
                fontsize=7, color='#e2e8f0', style='italic')
    
    if port:
        ax.text(x + w/2, y + 0.12, f":{port}", ha='center', va='center', 
                fontsize=7, color='#fbbf24', fontweight='bold')
    
    if badge:
        badge_color = '#22c55e' if badge == 'P' else '#3b82f6' if badge == 'S' else '#a855f7'
        circle = plt.Circle((x + w - 0.15, y + h - 0.15), 0.12, 
                            facecolor=badge_color, edgecolor='white', linewidth=1)
        ax.add_patch(circle)
        ax.text(x + w - 0.15, y + h - 0.15, badge, ha='center', va='center', 
                fontsize=6, fontweight='bold', color='white')

def draw_layer(x, y, w, h, label, color=None):
    """Draw layer background"""
    box = FancyBboxPatch((x, y), w, h, 
                          boxstyle="round,pad=0.02,rounding_size=0.15",
                          facecolor=color or colors['layer_bg'], 
                          edgecolor='#475569', linewidth=1, alpha=0.5)
    ax.add_patch(box)
    ax.text(x + 0.2, y + h - 0.25, label, ha='left', va='top', 
            fontsize=11, fontweight='bold', color='#cbd5e1')

def draw_arrow(start, end, color, style='->', lw=2, curved=False, label=None):
    """Draw arrow with optional label"""
    connectionstyle = 'arc3,rad=0.2' if curved else 'arc3,rad=0'
    ax.annotate('', xy=end, xytext=start,
                arrowprops=dict(arrowstyle=style, color=color, lw=lw, 
                               connectionstyle=connectionstyle))
    if label:
        mid_x = (start[0] + end[0]) / 2
        mid_y = (start[1] + end[1]) / 2
        ax.text(mid_x, mid_y + 0.15, label, ha='center', va='bottom', 
                fontsize=6, color=color, fontweight='bold',
                bbox=dict(boxstyle='round,pad=0.1', facecolor='#0f172a', 
                         edgecolor=color, alpha=0.9))

def draw_bidirectional(start, end, color, lw=1.5):
    """Draw bidirectional arrow"""
    ax.annotate('', xy=end, xytext=start,
                arrowprops=dict(arrowstyle='<->', color=color, lw=lw))

# ============ TITLE ============
ax.text(12, 17.5, 'ZenseAI.QI - Complete Architecture', ha='center', va='center', 
        fontsize=24, fontweight='bold', color=colors['text'])
ax.text(12, 17.0, 'AI-Powered QA Workflow Platform | Standalone & Pipeline Modes', 
        ha='center', va='center', fontsize=11, color=colors['text_muted'])

# ============ LEGEND ============
legend_items = [
    (colors['pipeline_agent'], 'Pipeline Agent (P)', 0.5),
    (colors['standalone_agent'], 'Standalone Agent (S)', 4.5),
    (colors['shared_agent'], 'Both Modes (B)', 8.5),
    (colors['arrow_pipeline'], '--- Pipeline Flow', 12.5),
    (colors['arrow_standalone'], '--- Standalone Flow', 16),
    (colors['arrow_kb'], '--- KB/RAG Flow', 19.5),
]
for color, label, x in legend_items:
    ax.add_patch(FancyBboxPatch((x, 16.3), 0.3, 0.2, boxstyle="round,pad=0.02",
                                 facecolor=color, edgecolor='white', alpha=0.9))
    ax.text(x + 0.4, 16.4, label, fontsize=8, color='#e2e8f0', va='center')

# ============ USER INPUT LAYER ============
draw_layer(0.3, 14.5, 23.4, 1.5, 'INPUT SOURCES')

ax.text(2, 15.2, '[Requirements]', fontsize=10, ha='center', color='#fbbf24', fontweight='bold')
ax.text(2, 14.85, 'BRD/PRD/Specs', fontsize=7, ha='center', color='#94a3b8')

ax.text(6, 15.2, '[Test Cases]', fontsize=10, ha='center', color='#fbbf24', fontweight='bold')
ax.text(6, 14.85, 'Manual/Excel', fontsize=7, ha='center', color='#94a3b8')

ax.text(10, 15.2, '[Code/URLs]', fontsize=10, ha='center', color='#fbbf24', fontweight='bold')
ax.text(10, 14.85, 'Repos/Websites', fontsize=7, ha='center', color='#94a3b8')

ax.text(14, 15.2, '[Defects]', fontsize=10, ha='center', color='#fbbf24', fontweight='bold')
ax.text(14, 14.85, 'Bug Reports', fontsize=7, ha='center', color='#94a3b8')

ax.text(18, 15.2, '[Documents]', fontsize=10, ha='center', color='#fbbf24', fontweight='bold')
ax.text(18, 14.85, 'PDF/DOCX/TXT', fontsize=7, ha='center', color='#94a3b8')

ax.text(22, 15.2, '[Jira]', fontsize=10, ha='center', color='#fbbf24', fontweight='bold')
ax.text(22, 14.85, 'Stories/Epics', fontsize=7, ha='center', color='#94a3b8')

# ============ FRONTEND LAYER ============
draw_layer(0.3, 12.3, 23.4, 2, 'PRESENTATION LAYER')

draw_box(8, 12.7, 8, 1.3, colors['frontend'], 'Frontend (Next.js 16 / React 19)', 
         'Unified UI | Pipeline Builder | Agent Workspaces', '3000')

# Storage
draw_box(17, 12.7, 3, 1.3, colors['storage'], 'Browser Storage', 'localStorage', None)
draw_box(20.5, 12.7, 3, 1.3, colors['storage'], 'Session State', 'Context/Auth', None)

# Arrows from inputs to frontend
for x in [2, 6, 10, 14, 18, 22]:
    draw_arrow((x, 14.5), (12, 14), colors['text_muted'], lw=1)

# Frontend to storage
draw_bidirectional((16, 13.35), (17, 13.35), '#94a3b8')

# ============ PIPELINE MODE SECTION ============
draw_layer(0.3, 7.8, 11.2, 4.3, 'PIPELINE MODE (Sequential Execution)')

# Pipeline agents
draw_box(0.8, 10.3, 2.5, 1.3, colors['pipeline_agent'], 'DeepSpeci', 'Req Analysis', '8000', 'P')
draw_box(3.8, 10.3, 2.5, 1.3, colors['pipeline_agent'], 'CaseGeni', 'Test Gen', '8001', 'P')
draw_box(6.8, 10.3, 2.5, 1.3, colors['pipeline_agent'], 'Auto-PlayPilot', 'Automation', '8002', 'P')
draw_box(0.8, 8.3, 2.5, 1.3, colors['pipeline_agent'], 'Defect Intel', 'Root Cause', '8003', 'P')

# Pipeline flow arrows
draw_arrow((3.3, 10.95), (3.8, 10.95), colors['arrow_pipeline'], lw=3, label='Stories')
draw_arrow((6.3, 10.95), (6.8, 10.95), colors['arrow_pipeline'], lw=3, label='Cases')
draw_arrow((8.05, 10.3), (2.05, 9.6), colors['arrow_pipeline'], lw=2, curved=True, label='Scripts')

# Pipeline description
ax.text(5.9, 8.05, 'Req -> Stories -> Test Cases -> Scripts -> Analysis', 
        ha='center', fontsize=8, color='#22c55e', style='italic')

# ============ STANDALONE MODE SECTION ============
draw_layer(12, 7.8, 11.7, 4.3, 'STANDALONE MODE (Independent Execution)')

# Standalone agents - Row 1
draw_box(12.5, 10.3, 2.4, 1.3, colors['standalone_agent'], 'Secure-Xi', 'Security', '8004', 'S')
draw_box(15.2, 10.3, 2.4, 1.3, colors['standalone_agent'], 'Accessibility', 'WCAG', '8005', 'S')
draw_box(17.9, 10.3, 2.4, 1.3, colors['standalone_agent'], 'Game-Xi', 'Game QA', '8006', 'S')
draw_box(20.6, 10.3, 2.7, 1.3, colors['standalone_agent'], 'Perf-Xi', 'Performance', '8008', 'S')

# Standalone agents - Row 2
draw_box(12.5, 8.3, 2.4, 1.3, colors['standalone_agent'], 'Predictive', 'Prediction', '8003', 'S')
draw_box(15.2, 8.3, 2.4, 1.3, colors['standalone_agent'], 'Test Optimize', 'Optimize', '8003', 'S')
draw_box(17.9, 8.3, 2.4, 1.3, colors['standalone_agent'], 'Knowledge', 'Extract', '8003', 'S')
draw_box(20.6, 8.3, 2.7, 1.3, colors['standalone_agent'], 'DataGeni', 'Data Gen', '-', 'S')

# Standalone description
ax.text(17.85, 8.05, 'Each agent works independently on direct input', 
        ha='center', fontsize=8, color='#3b82f6', style='italic')

# ============ SHARED SERVICES LAYER ============
draw_layer(0.3, 4.8, 23.4, 2.7, 'SHARED SERVICES (Used by All Agents)')

# Knowledge Base (RAG)
draw_box(1, 5.3, 4.5, 1.8, colors['shared_agent'], 'Knowledge Base (RAG)', 
         'Vector Search | Hybrid | Embeddings', '8009', 'B')

# LLM Gateway
draw_box(6, 5.3, 4.5, 1.8, colors['external'], 'LLM Gateway', 
         'Gemini | Azure OpenAI | Ollama', None)

# Document Processor
draw_box(11, 5.3, 4, 1.8, '#0d9488', 'Doc Processor', 
         'PDF | DOCX | Images | OCR', None)

# Integration Hub
draw_box(15.5, 5.3, 4, 1.8, colors['external'], 'Integration Hub', 
         'Jira | MCP | REST APIs', None)

# Artifact Store
draw_box(20, 5.3, 3.5, 1.8, colors['storage'], 'Artifact Store', 
         'Reports | Scripts | Logs', None)

# KB connections to agents
for x in [2.05, 5.05, 8.05]:  # Pipeline agents
    draw_arrow((3.25, 7.1), (x, 8.3), colors['arrow_kb'], lw=1.5)

for x in [13.7, 16.4, 19.1, 21.95]:  # Standalone agents row 1
    draw_arrow((3.25, 7.1), (x, 8.3), colors['arrow_kb'], lw=1, curved=True)

# LLM connections
draw_arrow((8.25, 7.1), (2.05, 8.3), colors['arrow_data'], lw=1)
draw_arrow((8.25, 7.1), (5.05, 8.3), colors['arrow_data'], lw=1)
draw_arrow((8.25, 7.1), (8.05, 8.3), colors['arrow_data'], lw=1)
draw_arrow((8.25, 7.1), (13.7, 8.3), colors['arrow_data'], lw=1, curved=True)

# ============ DATA LAYER ============
draw_layer(0.3, 2.3, 23.4, 2.3, 'DATA LAYER')

draw_box(1, 2.7, 4, 1.5, colors['database'], 'PostgreSQL + pgvector', 
         'Vectors | Metadata | Projects', '5432')

draw_box(5.5, 2.7, 3.5, 1.5, '#dc2626', 'FAISS Index', 
         'Fast Similarity Search', None)

draw_box(9.5, 2.7, 4, 1.5, '#7c3aed', 'File System', 
         'Documents | Generated Code', None)

draw_box(14, 2.7, 4, 1.5, colors['external'], 'External APIs', 
         'Jira | GitHub | CI/CD', None)

draw_box(18.5, 2.7, 5, 1.5, colors['external'], 'LLM Providers', 
         'Google | Azure | Ollama | LMStudio', None)

# Data layer connections
draw_arrow((3, 5.3), (3, 4.2), colors['database'], lw=2)
draw_arrow((7.25, 5.3), (7.25, 4.2), '#dc2626', lw=1.5)
draw_arrow((13, 5.3), (11.5, 4.2), '#7c3aed', lw=1.5)
draw_arrow((17.5, 5.3), (16, 4.2), colors['external'], lw=1.5)
draw_arrow((8.25, 5.3), (21, 4.2), colors['external'], lw=1.5, curved=True)

# ============ INFRASTRUCTURE LAYER ============
draw_layer(0.3, 0.3, 23.4, 1.8, 'INFRASTRUCTURE')

infra_items = [
    ('Podman', 'Containers', 2),
    ('dev.sh', 'Orchestrate', 5.5),
    ('.env', 'Config', 8.5),
    ('Python venv', 'Isolation', 11.5),
    ('Node.js', 'Runtime', 14.5),
    ('Makefile', 'Build', 17.5),
    ('kill.sh', 'Cleanup', 20.5),
]
for label, sub, x in infra_items:
    draw_box(x - 1.2, 0.6, 2.4, 1.1, '#475569', label, sub, None)

# ============ FRONTEND TO AGENTS ARROWS ============
# To Pipeline agents
draw_arrow((10, 12.7), (2.05, 11.6), colors['arrow_pipeline'], lw=2, label='Start Pipeline')

# To Standalone agents  
draw_arrow((14, 12.7), (13.7, 11.6), colors['arrow_standalone'], lw=2)
draw_arrow((14, 12.7), (16.4, 11.6), colors['arrow_standalone'], lw=2)
draw_arrow((14, 12.7), (19.1, 11.6), colors['arrow_standalone'], lw=2)
draw_arrow((14, 12.7), (21.95, 11.6), colors['arrow_standalone'], lw=2)

# ============ OUTPUT ANNOTATIONS ============
ax.text(1.5, 11.85, 'OUTPUT: Refined Stories,\nQuality Gates, Traceability', 
        fontsize=6, color='#86efac', ha='center',
        bbox=dict(boxstyle='round,pad=0.15', facecolor='#0f172a', edgecolor='#22c55e', alpha=0.8))

ax.text(5.05, 11.85, 'OUTPUT: Test Cases,\nScenarios, Coverage', 
        fontsize=6, color='#86efac', ha='center',
        bbox=dict(boxstyle='round,pad=0.15', facecolor='#0f172a', edgecolor='#22c55e', alpha=0.8))

ax.text(8.05, 11.85, 'OUTPUT: Automation\nScripts, Page Objects', 
        fontsize=6, color='#86efac', ha='center',
        bbox=dict(boxstyle='round,pad=0.15', facecolor='#0f172a', edgecolor='#22c55e', alpha=0.8))

ax.text(13.7, 11.85, 'OUTPUT: Vuln\nReport', 
        fontsize=6, color='#93c5fd', ha='center',
        bbox=dict(boxstyle='round,pad=0.15', facecolor='#0f172a', edgecolor='#3b82f6', alpha=0.8))

ax.text(16.4, 11.85, 'OUTPUT: WCAG\nAudit', 
        fontsize=6, color='#93c5fd', ha='center',
        bbox=dict(boxstyle='round,pad=0.15', facecolor='#0f172a', edgecolor='#3b82f6', alpha=0.8))

ax.text(19.1, 11.85, 'OUTPUT: Game\nTest Plan', 
        fontsize=6, color='#93c5fd', ha='center',
        bbox=dict(boxstyle='round,pad=0.15', facecolor='#0f172a', edgecolor='#3b82f6', alpha=0.8))

ax.text(21.95, 11.85, 'OUTPUT: Perf\nMetrics', 
        fontsize=6, color='#93c5fd', ha='center',
        bbox=dict(boxstyle='round,pad=0.15', facecolor='#0f172a', edgecolor='#3b82f6', alpha=0.8))

# ============ MODE SWITCH INDICATOR ============
ax.add_patch(FancyBboxPatch((10.5, 9.5), 2.5, 0.8, boxstyle="round,pad=0.02",
                             facecolor='#fbbf24', edgecolor='white', alpha=0.95))
ax.text(11.75, 9.9, 'MODE SWITCH', ha='center', va='center', 
        fontsize=8, fontweight='bold', color='#0f172a')

draw_arrow((10.5, 9.9), (9.3, 9.9), '#fbbf24', lw=2)
draw_arrow((13, 9.9), (12.5, 9.9), '#fbbf24', lw=2)

# Save
plt.tight_layout()
plt.savefig('/Users/AG125765/NewZen/zense_ai_qi_v33/docs/arch/zenseai-full-architecture.png', 
            dpi=150, facecolor='#0f172a', edgecolor='none', bbox_inches='tight', pad_inches=0.3)
plt.savefig('/Users/AG125765/NewZen/zense_ai_qi_v33/docs/arch/zenseai-full-architecture.svg', 
            format='svg', facecolor='#0f172a', edgecolor='none', bbox_inches='tight', pad_inches=0.3)

print("=" * 60)
print("Full Architecture Diagrams Generated:")
print("  - docs/arch/zenseai-full-architecture.png")
print("  - docs/arch/zenseai-full-architecture.svg")
print("=" * 60)
