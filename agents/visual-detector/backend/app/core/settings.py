from pydantic_settings import BaseSettings
from pydantic import field_validator
from pathlib import Path
from typing import List


class Settings(BaseSettings):
    # Database (shared platform Postgres)
    DATABASE_URL: str = ""

    # Encryption key (must match Common Backend's ENCRYPTION_KEY for decrypting source configs)
    ENCRYPTION_KEY: str = ""

    # Playwright
    PLAYWRIGHT_PROJECT_DIR: str = ""
    PLAYWRIGHT_HEADED: bool = False  # headless by default; set True for local dev

    # Max number of Playwright runs that may execute concurrently in a single
    # batch. Each parallel run gets its own isolated workspace + browser; sized
    # to fit comfortably in the 8-slot ThreadPoolExecutor.
    MAX_PARALLEL_RUNS: int = 4

    LOG_LEVEL: str = "INFO"
    CORS_ORIGINS: List[str] = [
        "http://localhost:3000",     # Platform frontend (Next.js)
        "http://localhost:3001",     # Common Backend
        "http://localhost:5173",     # Standalone dev (legacy)
        "http://127.0.0.1:5173",
    ]

    # SSL verification for outbound HTTP (Figma API, LLM APIs)
    SSL_VERIFY: bool = True

    model_config = {"env_file": ".env", "env_file_encoding": "utf-8", "extra": "ignore"}

    @field_validator("PLAYWRIGHT_PROJECT_DIR")
    @classmethod
    def resolve_playwright_dir(cls, v: str) -> str:
        if v:
            return str(Path(v).resolve())
        # Default: sibling playwright-runner/ directory
        default = Path(__file__).parent.parent.parent.parent / "playwright-runner"
        return str(default.resolve())


settings = Settings()
