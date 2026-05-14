from typing import Optional, List
from pydantic import BaseModel


class HttpAuthInput(BaseModel):
    username: str
    password: str


class RunInputRequest(BaseModel):
    label: Optional[str] = None
    figmaFileKey: str
    figmaNodeId: str          # mandatory — required for baseline fetch and code generation
    targetUrl: str
    httpAuth: Optional[HttpAuthInput] = None
    deviceProfile: str = "desktop"
    mobileMode: Optional[str] = None          # "browser-responsive" | "cloud-device"
    cloudPlatform: Optional[str] = None       # "android" | "ios"
    cloudDeviceId: Optional[str] = None       # device id from catalog
    cloudBrowser: Optional[str] = None        # "chrome" | "safari"


class CreateRunsRequest(BaseModel):
    inputs: List[RunInputRequest]


class RunInputPublic(BaseModel):
    figmaFileKey: str
    figmaTokenMasked: str
    figmaNodeId: str
    targetUrl: str
    deviceProfile: str = "desktop"
    mobileMode: Optional[str] = None
    cloudPlatform: Optional[str] = None
    cloudDeviceId: Optional[str] = None


class RunBaselineResponse(BaseModel):
    jsonPath: Optional[str] = None
    imagePath: Optional[str] = None
    cacheHit: bool = False


class RunExecutionResponse(BaseModel):
    startedAt: Optional[str] = None
    endedAt: Optional[str] = None
    exitCode: Optional[int] = None


class RunSummaryResponse(BaseModel):
    result: Optional[str] = None
    totalTests: int = 0
    passed: int = 0
    failed: int = 0
    durationMs: int = 0


class RunArtifactsResponse(BaseModel):
    playwrightReportDir: Optional[str] = None
    customReportPath: Optional[str] = None
    mkArchiveDir: Optional[str] = None
    htmlReportIndexPath: Optional[str] = None


class RunResponse(BaseModel):
    id: str
    label: Optional[str] = None
    createdAt: str
    updatedAt: str
    status: str
    input: RunInputPublic
    providerConfigId: Optional[str] = None
    baseline: Optional[RunBaselineResponse] = None
    execution: Optional[RunExecutionResponse] = None
    summary: Optional[RunSummaryResponse] = None
    artifacts: Optional[RunArtifactsResponse] = None
    error: Optional[str] = None


class RunStatusResponse(BaseModel):
    id: str
    status: str
    phase: Optional[str] = None
