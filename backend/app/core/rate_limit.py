"""In-memory sliding-window rate limiter.

SINGLE-INSTANCE ONLY: state lives in this process. When the API scales to several
instances the limiter moves behind the same interface to a Postgres-backed store
(per plan C.14; Redis is intentionally not used in the MVP).
"""

import time
from collections import defaultdict, deque
from collections.abc import Callable


class SlidingWindowLimiter:
    def __init__(self, clock: Callable[[], float] = time.monotonic) -> None:
        self._hits: dict[str, deque[float]] = defaultdict(deque)
        self._clock = clock
        self._calls = 0

    def hit(self, key: str, limit: int, window_seconds: float = 60.0) -> tuple[bool, int]:
        """Record a request. Returns (allowed, retry_after_seconds)."""
        now = self._clock()
        q = self._hits[key]
        while q and q[0] <= now - window_seconds:
            q.popleft()
        self._calls += 1
        if self._calls % 1000 == 0:
            self._gc(now, window_seconds)
        if len(q) >= limit:
            return False, max(1, int(q[0] + window_seconds - now) + 1)
        q.append(now)
        return True, 0

    def remaining(self, key: str, limit: int) -> int:
        return max(0, limit - len(self._hits.get(key, ())))

    def _gc(self, now: float, window: float) -> None:
        for k in [k for k, q in self._hits.items() if not q or q[-1] <= now - window]:
            del self._hits[k]

    def reset(self) -> None:
        self._hits.clear()
