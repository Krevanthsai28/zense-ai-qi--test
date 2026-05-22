from __future__ import annotations

import time
import threading
from typing import Dict, Tuple


class TokenBucketRateLimiter:
    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._buckets: Dict[Tuple[str, str], _Bucket] = {}

    def allow(self, tool_id: str, tenant_id: str, rpm: int) -> bool:
        key = (tool_id, tenant_id)
        with self._lock:
            bucket = self._buckets.get(key)
            if bucket is None:
                bucket = _Bucket(rpm)
                self._buckets[key] = bucket
            return bucket.consume()


class _Bucket:
    def __init__(self, rpm: int) -> None:
        self.rpm = max(1, rpm)
        self.tokens = float(self.rpm)
        self.last_refill = time.monotonic()

    def consume(self) -> bool:
        now = time.monotonic()
        elapsed = now - self.last_refill
        self.tokens = min(float(self.rpm), self.tokens + elapsed * (self.rpm / 60.0))
        self.last_refill = now
        if self.tokens >= 1.0:
            self.tokens -= 1.0
            return True
        return False
