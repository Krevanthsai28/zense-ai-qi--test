from dataclasses import dataclass,field
from datetime import datetime
from typing import Optional
from enum import Enum

class SourceType(str,Enum):
    ELASTIC_APM  = 'elastic_apm'
    CSV          = 'csv'
    JSON_TRACE   = 'json_trace'
    ACCESS_LOG   = 'access_log'

class SignalType(str,Enum):
    SESSION_ID   = 'session_id'
    USER_ID      = 'user_id'
    IP_WINDOW    = 'ip_window'
    NONE         = 'none'

@dataclass
class QualityFlags:
    has_session_signal:  bool = False
    has_user_signal:     bool = False
    clock_skew_detected: bool = False
    is_synthetic:        bool = False
    is_bot:              bool = False

@dataclass
class TraceRecord:
    timestamp:     datetime
    endpoint:      str
    duration_ms:   float
    status_code:   int
    source_type:   SourceType
    session_id:    Optional[str] = None
    user_id:       Optional[str] = None
    method:        Optional[str] = None
    payload_bytes: Optional[int] = None
    ip_address:    Optional[str] = None
    user_agent:    Optional[str] = None
    resolved_session_id: Optional[str] = None
    signal_used:   SignalType = SignalType.NONE
    quality:       QualityFlags = field(default_factory=QualityFlags)

    def is_error(self) -> bool:
        return self.status_code >= 400

    def is_success(self) -> bool:
        return self.status_code < 400

    def endpoint_base(self) -> str:
        import re
        return re.sub(r'/[0-9]{4,}', '/{id}', self.endpoint)
