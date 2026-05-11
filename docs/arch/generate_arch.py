#!/usr/bin/env python3
"""
ZenseAI.QI Architecture Diagram Generator
Generates a comprehensive architecture visualization
"""

import matplotlib.pyplot as plt
import matplotlib.patches as mpatches
from matplotlib.patches import FancyBboxPatch, FancyArrowPatch
import numpy as np

# Create figure with dark theme
fig, ax = plt.subplots(1, 1, figsize=(20, 14), facecolor='#1a1a2e')
ax.set_facecolor('#1a1a2e')
ax.set_xlim(0, 20)
ax.set_ylim(0, 14)
ax.axis('off')

# Color palette
colors = {
    'frontend': '#4f46e5',      # Indigo
    'agent_primary': '#059669', # Emerald
    'agent_secondary': '#0891b2', # Cyan
    'database': '#dc2626',      # Red
    'external': '#7c3aed',      # Purple
    'layer': '#374151',         # Gray
    'text': '#ffffff',
    'text_dark': '#1f2937',
    'arrow': '#94a3b8',
    'highlight': '#fbbf24',     # Yellow
}

def draw_box(x, y, w, h, color, label, sublabel=None, port=None, radius=0.15):
    """Draw a rounded rectangle with label"""
    box = FancyBboxPatch((x, y), w, h, 
                          boxstyle=f"round,pad=0.02,rounding_size={radius}",
                          facecolor=color, edgecolor='white', linewidth=1.5, alpha=0.9)
    ax.add_patch(box)
    
    # Main label
    text_y = y + h/2 + (0.15 if sublabel else 0)
    ax.text(x + w/2, text_y, label, ha='center', va='center', 
            fontsize=9, fontweight='bold', color=colors['text'])
    
    # Sublabel (technology)
    if sublabel:
        ax.text(x + w/2, y + h/2 - 0.2, sublabel, ha='center', va='center', 
                fontsize=7, color='#d1d5db', style='italic')
    
    # Port number
    if port:
        ax.text(x + w/2, y + 0.15, f":{port}", ha='center', va='center', 
                fontsize=7, color=colors['highlight'], fontweight='bold')

def draw_layer_box(x, y, w, h, label):
    """Draw a layer background box"""
    box = FancyBboxPatch((x, y), w, h, 
                          boxstyle="round,pad=0.02,rounding_size=0.2",
                          facecolor=colors['layer'], edgecolor='#4b5563', 
                          linewidth=1, alpha=0.3)
    ax.add_patch(box)
    ax.text(x + 0.15, y + h - 0.25, label, ha='left', va='top', 
            fontsize=10, fontweight='bold', color='#9ca3af')

def draw_arrow(start, end, style='->'):
    """Draw an arrow between two points"""
    ax.annotate('', xy=end, xytext=start,
                arrowprops=dict(arrowstyle=style, color=colors['arrow'], 
                               lw=1.5, connectionstyle='arc3,rad=0'))

# ============ TITLE ============
ax.text(10, 13.5, 'ZenseAI.QI Architecture', ha='center', va='center', 
        fontsize=22, fontweight='bold', color=colors['text'])
ax.text(10, 13.0, 'AI-Powered QA Workflow Platform', ha='center', va='center', 
        fontsize=12, color='#9ca3af')

# ============ PRESENTATION LAYER ============
draw_layer_box(0.5, 10.5, 19, 2.2, 'PRESENTATION LAYER')

# Frontend
draw_box(7, 11, 6, 1.4, colors['frontend'], 'Frontend', 'Next.js 16 / React 19', '3000')

# User icons
ax.text(2, 11.7, '[Users]', fontsize=10, ha='center', va='center', color='#9ca3af')
ax.text(2, 11.2, '', fontsize=8, ha='center', va='center', color='#9ca3af')

# Browser storage
draw_box(15, 11, 3.5, 1.4, '#6366f1', 'Browser Storage', 'localStorage', None)

# Arrows
draw_arrow((3, 11.7), (7, 11.7))
draw_arrow((13, 11.7), (15, 11.7))

# ============ AI AGENTS LAYER ============
draw_layer_box(0.5, 5.5, 19, 4.7, 'AI AGENTS LAYER')

# Row 1 - Primary Agents
draw_box(1, 8.5, 2.8, 1.3, colors['agent_primary'], 'DeepSpeci', 'Python/FastAPI', '8000')
draw_box(4.1, 8.5, 2.8, 1.3, colors['agent_primary'], 'CaseGeni', 'Python/FastAPI', '8001')
draw_box(7.2, 8.5, 2.8, 1.3, colors['agent_primary'], 'Auto-PlayPilot', 'Node/Express', '8002')
draw_box(10.3, 8.5, 2.8, 1.3, colors['agent_secondary'], 'Secure-Xi', 'Python/FastAPI', '8004')
draw_box(13.4, 8.5, 2.8, 1.3, colors['agent_secondary'], 'Accessibility', 'Node/Express', '8005')
draw_box(16.5, 8.5, 2.8, 1.3, colors['agent_secondary'], 'Game-Xi', 'Python/FastAPI', '8006')

# Row 2 - Secondary Agents
draw_box(1, 6.5, 2.8, 1.3, colors['agent_secondary'], 'Perf-Xi', 'Python/FastAPI', '8008')
draw_box(4.1, 6.5, 2.8, 1.3, colors['agent_secondary'], 'Defect Intel', 'Next.js API', '8003')
draw_box(7.2, 6.5, 2.8, 1.3, colors['agent_secondary'], 'Predictive Intel', 'Next.js API', '8003')
draw_box(10.3, 6.5, 2.8, 1.3, colors['agent_secondary'], 'Test Optimize', 'Next.js API', '8003')
draw_box(13.4, 6.5, 2.8, 1.3, colors['agent_secondary'], 'Knowledge Graph', 'Next.js API', '8003')
draw_box(16.5, 6.5, 2.8, 1.3, '#0d9488', 'Knowledge Base', 'Python/FastAPI', '8009')

# ============ DATA & INTEGRATION LAYER ============
draw_layer_box(0.5, 2.2, 19, 3, 'DATA & INTEGRATION LAYER')

# Databases
draw_box(1, 3, 3, 1.5, colors['database'], 'PostgreSQL', 'pgvector / Knowledge', '5432')
draw_box(4.5, 3, 3, 1.5, '#ea580c', 'FAISS', 'Vector Store', None)
draw_box(8, 3, 3, 1.5, '#2563eb', 'File Storage', 'Artifacts / Reports', None)

# External Integrations
draw_box(12, 3, 2.8, 1.5, colors['external'], 'Jira API', 'REST / MCP', None)
draw_box(15.2, 3, 3.5, 1.5, colors['external'], 'LLM Providers', 'Gemini/Azure/Ollama', None)

# ============ INFRASTRUCTURE LAYER ============
draw_layer_box(0.5, 0.3, 19, 1.6, 'INFRASTRUCTURE')

draw_box(1, 0.6, 3, 1, '#475569', 'Podman', 'Containers', None)
draw_box(4.5, 0.6, 3, 1, '#475569', 'dev.sh', 'Orchestration', None)
draw_box(8, 0.6, 3, 1, '#475569', '.env', 'Configuration', None)
draw_box(11.5, 0.6, 3, 1, '#475569', 'Python venv', 'Isolation', None)
draw_box(15, 0.6, 3.5, 1, '#475569', 'Node modules', 'Dependencies', None)

# ============ VERTICAL FLOW ARROWS ============
# Frontend to agents
for x in [2.4, 5.5, 8.6, 11.7, 14.8, 17.9]:
    draw_arrow((x, 11), (x, 9.8))

# Agents to data
draw_arrow((2.5, 6.5), (2.5, 4.5))
draw_arrow((6, 6.5), (6, 4.5))
draw_arrow((17.9, 6.5), (17.9, 4.5))

# ============ PIPELINE FLOW ============
ax.annotate('', xy=(4.1, 9.2), xytext=(3.8, 9.2),
            arrowprops=dict(arrowstyle='->', color=colors['highlight'], lw=2))
ax.annotate('', xy=(7.2, 9.2), xytext=(6.9, 9.2),
            arrowprops=dict(arrowstyle='->', color=colors['highlight'], lw=2))

# Pipeline label
ax.text(5.5, 10.2, 'Pipeline Flow: DeepSpeci -> CaseGeni -> Auto-PlayPilot', 
        ha='center', va='center', fontsize=9, color=colors['highlight'], 
        fontweight='bold', bbox=dict(boxstyle='round', facecolor='#1f2937', 
                                      edgecolor=colors['highlight'], alpha=0.8))

# ============ LEGEND ============
legend_y = 0.1
ax.add_patch(FancyBboxPatch((0.5, -0.8), 19, 0.8, boxstyle="round,pad=0.02",
                             facecolor='#1f2937', edgecolor='#4b5563', alpha=0.5))

# Legend items
items = [
    (colors['agent_primary'], 'Primary Agents'),
    (colors['agent_secondary'], 'Secondary Agents'),
    (colors['database'], 'Database'),
    (colors['external'], 'External Services'),
    (colors['frontend'], 'Frontend'),
]
for i, (color, label) in enumerate(items):
    x = 1.5 + i * 3.8
    ax.add_patch(FancyBboxPatch((x, -0.6), 0.4, 0.3, boxstyle="round,pad=0.02",
                                 facecolor=color, edgecolor='white', alpha=0.9))
    ax.text(x + 0.6, -0.45, label, fontsize=8, color='#d1d5db', va='center')

# Save
plt.tight_layout()
plt.savefig('/Users/AG125765/NewZen/zense_ai_qi_v33/docs/arch/zenseai-architecture.png', 
            dpi=150, facecolor='#1a1a2e', edgecolor='none', bbox_inches='tight',
            pad_inches=0.3)
plt.savefig('/Users/AG125765/NewZen/zense_ai_qi_v33/docs/arch/zenseai-architecture.svg', 
            format='svg', facecolor='#1a1a2e', edgecolor='none', bbox_inches='tight',
            pad_inches=0.3)

print("✅ Architecture diagrams generated:")
print("   - docs/arch/zenseai-architecture.png")
print("   - docs/arch/zenseai-architecture.svg")
