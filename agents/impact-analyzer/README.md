# Impact Analyzer Agent

AI-powered change impact analysis and test case impact assessment platform.

## Overview

Impact Analyzer helps teams understand the impact of change requests (CRs) on existing test cases, identifies coverage gaps, and generates new test cases to ensure comprehensive coverage.

## Key Features

- **Impact Analysis**: Analyze how change requests impact existing test cases
- **Impacted Test Cases**: Get a prioritized list of affected test cases with linked requirements
- **Coverage Gap Analysis**: Identify missing test coverage areas
- **Test Generation**: Generate new test cases to cover identified gaps
- **Tree View**: Visual representation of existing vs. new test cases

## Architecture

### Backend Stack
- Python 3.10+
- FastAPI
- Pydantic for data validation
- Streaming responses for real-time updates

### Endpoints

#### Health Check
- `GET /health` — Service health status

#### Impact Analysis
- `POST /analyze` — Synchronous impact analysis
- `POST /analyze/stream` — Streaming impact analysis with progress updates

## Running the Service

### Development

```bash
cd agents/impact-analyzer
python -m venv .venv
source .venv/bin/activate  # or .venv\Scripts\activate on Windows
pip install -r requirements.txt
python backend/main.py
```

Service runs on `http://localhost:8007`

### Production

```bash
cd agents/impact-analyzer && .venv/bin/uvicorn backend.main:app --host 0.0.0.0 --port 8007 --reload
```

## API Reference

### POST /analyze

Analyze the impact of a change request.

**Request Body:**
```json
{
  "change_request": "Add two-factor authentication to login flow",
  "llm_model": "gemini-2.5-flash",
  "llm_temperature": 1.0,
  "kb_enabled": true,
  "kb_project_ids": ["global"]
}
```

**Response:**
```json
{
  "analysis_id": "uuid",
  "change_request": "...",
  "impacted_test_cases": [...],
  "summary_stats": {...},
  "generated_test_cases": [...]
}
```

### POST /analyze/stream

Stream analysis with progress updates.

**SSE Events:**
- `start` — Analysis started
- `progress` — Progress update with stage and percentage
- `complete` — Analysis complete with full result
- `error` — Error occurred

## Integration

This agent integrates with:
- **DeepSpeci** — Requirement analysis and understanding
- **CaseGeni** — Test case generation
- **Knowledge Base** — Context retrieval for impact analysis
