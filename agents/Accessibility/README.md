# Accessibility Audit System

An automated accessibility auditing workflow using GitHub Copilot with Playwright MCP for crawling websites and evaluating WCAG 2.1 AA compliance.

## Overview

This system provides a lightweight, AI-powered approach to accessibility testing. Simply provide a website URL in GitHub Copilot Chat, and the system will:

- **Crawl** the website discovering internal pages
- **Scan** each page for accessibility violations
- **Evaluate** against WCAG 2.1 Level AA guidelines
- **Generate** a detailed Markdown report
- **Create** an interactive HTML dashboard

No complex setup required — just use natural language commands in Copilot Chat.

## Features

### 🔍 Automated Site Crawling
- Discovers internal links from the root URL
- Filters to same-domain pages only
- Removes duplicates and non-content links
- Limits to ~20 pages for lightweight scanning

### ♿ Multi-Page Accessibility Scanning
- Visits each discovered page
- Captures page DOM structure
- Evaluates against accessibility criteria
- Records issues with element selectors

### 📋 WCAG-Based Evaluation
Checks for violations including:
- Missing image alt text (SC 1.1.1)
- Form inputs without labels (SC 1.3.1, 4.1.2)
- Invalid ARIA roles and attributes (SC 4.1.2)
- Heading hierarchy issues (SC 1.3.1)
- Missing landmarks (SC 1.3.1)
- Empty link/button text (SC 2.4.4, 4.1.2)
- Color contrast issues (SC 1.4.3)
- Missing language declaration (SC 3.1.1)
- Keyboard accessibility (SC 2.1.1)

### 📊 Report Generation
- Structured Markdown reports
- Severity classification (Critical/Serious/Moderate/Minor)
- **POUR principle categorization** (Perceivable/Operable/Understandable/Robust)
- WCAG Success Criterion mapping
- Remediation guidance for each issue

### 📈 Interactive HTML Dashboard
- Visual severity distribution chart
- **POUR principles overview** with distribution chart
- **POUR-based filtering** and insights
- Clickable page navigation
- Expandable issue cards with POUR tags
- Severity filtering
- Works offline in any browser

### 🎯 POUR Principles Analysis
All issues are categorized by WCAG's four core accessibility principles:
- **Perceivable**: Content presentation (alt text, contrast, captions)
- **Operable**: User interaction (keyboard, navigation, focus)
- **Understandable**: Information clarity (language, labels, errors)
- **Robust**: Technology compatibility (ARIA, semantic HTML)

## Architecture

```
┌─────────────────────────────────────────────────────────────┐
│                    GitHub Copilot Chat                       │
│                                                              │
│   User: "Run an accessibility audit for https://example.com" │
└─────────────────────────────────────────────────────────────┘
                              │
                              ▼
┌─────────────────────────────────────────────────────────────┐
│                   Copilot Agent Workflow                     │
│                                                              │
│   1. Parse URL from user request                            │
│   2. Initialize Playwright MCP browser                      │
└─────────────────────────────────────────────────────────────┘
                              │
                              ▼
┌─────────────────────────────────────────────────────────────┐
│                    Playwright MCP                            │
│                                                              │
│   • Navigate to pages                                        │
│   • Capture DOM snapshots                                    │
│   • Execute accessibility evaluations                        │
└─────────────────────────────────────────────────────────────┘
                              │
                              ▼
┌─────────────────────────────────────────────────────────────┐
│                  Accessibility Evaluation                    │
│                                                              │
│   For each page:                                            │
│   • Check images for alt text                               │
│   • Validate form labels                                    │
│   • Verify ARIA usage                                       │
│   • Analyze heading structure                               │
│   • Detect contrast issues                                  │
│   • Check keyboard accessibility                            │
└─────────────────────────────────────────────────────────────┘
                              │
                              ▼
┌─────────────────────────────────────────────────────────────┐
│                    Report Generation                         │
│                                                              │
│   • Aggregate findings across pages                         │
│   • Generate Markdown report                                │
│   • Create HTML dashboard from template                     │
└─────────────────────────────────────────────────────────────┘
                              │
                              ▼
┌─────────────────────────────────────────────────────────────┐
│                      Output Files                            │
│                                                              │
│   📄 accessibility-audit-[domain].md                        │
│   📊 accessibility-dashboard.html                           │
└─────────────────────────────────────────────────────────────┘
```

### Step-by-Step Process

1. **User Request**: User provides a website URL in Copilot Chat
2. **URL Parsing**: Agent extracts and validates the target URL
3. **Initial Navigation**: Playwright MCP opens the root URL
4. **Link Discovery**: Agent extracts all internal links from the page
5. **Link Filtering**: Duplicates, external links, and anchors are removed
6. **Page Crawling**: Each discovered page is visited (max 20 pages)
7. **DOM Capture**: Page structure is captured for each URL
8. **Accessibility Checks**: WCAG criteria are evaluated against the DOM
9. **Issue Recording**: Violations are logged with severity and remediation
10. **Report Compilation**: Findings are aggregated into Markdown format
11. **Dashboard Generation**: HTML dashboard is created from template
12. **Output Delivery**: Files are saved and summary returned to user

## Tools & Technologies

| Tool | Purpose |
|------|---------|
| **GitHub Copilot** | AI agent orchestration and natural language interface |
| **Playwright MCP** | Browser automation for page navigation and DOM capture |
| **Node.js** | Runtime environment for Playwright |
| **Chromium** | Headless browser for rendering pages |

### Why These Tools?

- **Playwright MCP**: Provides reliable, cross-browser automation with excellent DOM access. The MCP integration allows Copilot to control the browser directly.
- **No Additional Frameworks**: The system intentionally avoids heavy dependencies. All accessibility evaluation logic is handled by the Copilot agent using the DOM snapshot data.
- **Self-Contained Dashboard**: The HTML dashboard uses vanilla JavaScript with no external dependencies, ensuring it works offline and loads instantly.

## Installation

### Prerequisites

- Node.js 18+ installed
- GitHub Copilot extension in VS Code
- VS Code with MCP support

### Setup

1. Clone or open this repository in VS Code

2. Install dependencies:
   ```bash
   npm install
   ```

3. Install Playwright browsers:
   ```bash
   npx playwright install chromium
   ```

4. The MCP configuration is already set up in `.vscode/mcp.json`

## Usage

### Running an Audit

Open GitHub Copilot Chat and type:

```
Run an accessibility audit for https://example.com
```

Or use variations like:
- "Audit https://mysite.com for accessibility issues"
- "Check WCAG compliance for https://example.org"
- "Scan https://test.com for accessibility violations"

### What Happens

1. Copilot navigates to your URL using Playwright
2. Internal links are discovered and filtered
3. Each page is visited and evaluated
4. A Markdown report is generated and saved
5. The HTML dashboard is generated from the Markdown report
6. Summary is returned in chat

### Viewing Results

After the audit completes:

**Markdown Report**: Open `accessibility-audit-[domain].md` in any text editor or Markdown viewer. This is the source of truth for all findings.

**HTML Dashboard**: Open `accessibility-dashboard.html` in any web browser. The dashboard parses the Markdown report and provides an interactive view of the results. Self-contained and works offline.

## Output

### Generated Files

| File | Description |
|------|-------------|
| `accessibility-audit-[domain].md` | Detailed Markdown report (source of truth) |
| `accessibility-dashboard.html` | Interactive HTML dashboard (generated from report) |

### Report Structure

The Markdown report includes:

```markdown
# Accessibility Audit Report

## Summary
- URL Audited
- Date
- Pages Scanned
- Total Issues Found

## Severity Distribution
| Severity | Count |
|----------|-------|
| Critical | X     |
| Serious  | X     |
| Moderate | X     |
| Minor    | X     |

## POUR Principles Distribution
| Principle     | Count | Description                    |
|---------------|-------|--------------------------------|
| Perceivable   | X     | Content presentation issues    |
| Operable      | X     | Interaction/navigation issues  |
| Understandable| X     | Language/comprehension issues  |
| Robust        | X     | AT compatibility issues        |

## Detailed Findings

### Page: [URL]

#### Issue: [Title]
- Severity: Critical/Serious/Moderate/Minor
- WCAG SC: X.X.X
- POUR: Perceivable/Operable/Understandable/Robust
- Element: [selector]
- Description: [explanation]
- Remediation: [how to fix]

## Recommendations
[Overall guidance based on findings]
```

### Dashboard Features

The HTML dashboard is **dynamically generated from the Markdown report** and provides:

- **Overview Cards**: Quick stats on pages scanned and issue counts
- **Severity Chart**: Visual bar chart showing distribution
- **POUR Principles Overview**: Count cards for each principle with distribution chart
- **Page Navigator**: Click any page to see its specific issues
- **Issue Cards**: Expandable cards with full details and POUR tags
- **Severity Filters**: Focus on specific severity levels
- **POUR Filters**: Focus on specific accessibility principles
- **Offline Support**: Works without internet connection

## Example

### Input

```
Run an accessibility audit for https://example.com
```

### Output Summary

```
✅ Accessibility Audit Complete

📊 Summary:
- Pages Scanned: 12
- Total Issues: 47
- Critical: 5
- Serious: 18
- Moderate: 15
- Minor: 9

🎯 POUR Distribution:
- Perceivable: 18 (38%)
- Operable: 15 (32%)
- Understandable: 8 (17%)
- Robust: 6 (13%)

📄 Report saved to: accessibility-audit-example.md
📈 Dashboard saved to: accessibility-dashboard.html

Open the dashboard in your browser to explore the detailed findings.
```

## Project Structure

```
.
├── .github/
│   ├── agents/
│   │   └── accessibility-audit.md    # Agent workflow definition
│   ├── prompts/
│   │   └── Accessibility Testing.prompt.md
│   └── copilot-instructions.md       # Workspace instructions
├── .vscode/
│   └── mcp.json                      # Playwright MCP configuration
├── templates/
│   └── dashboard.html                # HTML dashboard template
├── package.json
└── README.md
```

## Limitations

- **Automated Testing Only**: This tool performs automated checks. Manual testing with assistive technologies is still required for full WCAG conformance verification.
- **JavaScript-Rendered Content**: Some dynamically loaded content may not be fully captured depending on timing.
- **Color Contrast**: Automated contrast checking has limitations; manual review is recommended.
- **Page Limit**: Scans are limited to ~20 pages to keep audits lightweight.

## Severity Definitions

| Severity | Description | Examples |
|----------|-------------|----------|
| **Critical** | Completely blocks access for some users | Missing form labels, images without alt text, keyboard traps |
| **Serious** | Significant barriers to access | Skipped heading levels, missing landmarks, color contrast failures |
| **Moderate** | Impacts usability but doesn't block access | Generic link text, missing lang attribute |
| **Minor** | Best practice issues | Redundant ARIA, minor structural issues |

## Contributing

This is a lightweight accessibility audit system. To extend:

1. Update `.github/agents/accessibility-audit.md` to add new checks
2. Modify `templates/dashboard.html` to enhance the dashboard UI
3. Add new evaluation criteria to the accessibility checklist

## License

ISC
