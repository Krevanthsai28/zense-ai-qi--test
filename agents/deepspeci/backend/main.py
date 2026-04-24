import sys
import os
import logging
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), '..')))

# Force UTF-8 output on Windows (avoids UnicodeEncodeError with cp1252/charmap)
if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
if hasattr(sys.stderr, "reconfigure"):
    sys.stderr.reconfigure(encoding="utf-8", errors="replace")

# Set root logger to INFO so application loggers (llm.*, agents.*, etc.) are visible
# in the terminal. Must be set before uvicorn.run() which configures uvicorn-specific
# loggers but leaves the root logger level alone.
logging.basicConfig(level=logging.INFO)

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from backend.routes import router

app = FastAPI(title="DeepSpeci API", description="AI-powered requirement intelligence platform")

# Allow all origins — consumed by the Next.js frontend and local dev
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Mount all routes at root (backward compat) AND at /api/v1
app.include_router(router)
app.include_router(router, prefix="/api/v1")


@app.get("/")
def root():
    return {"status": "ok", "service": "DeepSpeci API"}


if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=8000, timeout_keep_alive=600)
