from typing import Optional
from pydantic import BaseModel, Field
from datetime import datetime, timezone


def utcnow() -> str:
    return datetime.now(timezone.utc).isoformat()


class RunInput(BaseModel):
    figmaFileKey: str
    figmaTokenMasked: str
    figmaNodeId: str
    targetUrl: str
    deviceProfile: str = "desktop"
    mobileMode: Optional[str] = None          # "browser-responsive" | "cloud-device"
    cloudPlatform: Optional[str] = None       # "android" | "ios"
    cloudDeviceId: Optional[str] = None       # device id from catalog
    cloudBrowser: Optional[str] = None        # "chrome" | "safari"


class RunBaseline(BaseModel):
    jsonPath: Optional[str] = None
    imagePath: Optional[str] = None
    cacheHit: bool = False


class RunExecution(BaseModel):
    startedAt: Optional[str] = None
    endedAt: Optional[str] = None
    exitCode: Optional[int] = None
    playwrightProjectDir: Optional[str] = None


class RunSummary(BaseModel):
    result: Optional[str] = None  # PASSED | FAILED | ERROR
    totalTests: int = 0
    passed: int = 0
    failed: int = 0
    durationMs: int = 0


class RunArtifacts(BaseModel):
    playwrightReportDir: Optional[str] = None
    customReportPath: Optional[str] = None
    mkArchiveDir: Optional[str] = None
    htmlReportIndexPath: Optional[str] = None


class Run(BaseModel):
    id: str
    label: Optional[str] = None
    createdAt: str = Field(default_factory=utcnow)
    updatedAt: str = Field(default_factory=utcnow)
    status: str = "queued"  # queued | running | analysing | completed | failed | cancelled
    input: RunInput
    providerConfigId: Optional[str] = None
    baseline: Optional[RunBaseline] = None
    execution: Optional[RunExecution] = None
    summary: Optional[RunSummary] = None
    artifacts: Optional[RunArtifacts] = None
    error: Optional[str] = None
