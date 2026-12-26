"""One server-wide budget for Sleeper calls. Sleeper asks callers to stay under about 1000 calls a minute per IP (or the IP
can be blocked), and every user's calls leave from the server's one IP. The budget is a sliding 60 s window: page loads
may use up to CAP calls a minute (80% of Sleeper's limit), background work (the Telegram watcher) only up to
BACKGROUND_CAP, so the watcher can never take the room page loads need. A call over its cap waits for the window to
free up instead of failing. `live_ttl` paces live data inside that budget: FASTEST_S when the site is quiet, slower as
the budget or the server's CPU fills up.

`LimitedSession` applies it to any requests made to a Sleeper host; mark background work with `with priority(True):`
in the thread that makes the call."""

from __future__ import annotations

import os
import threading
import time
from collections import deque
from contextlib import contextmanager
from urllib.parse import urlsplit

import requests

CAP = 800
BACKGROUND_CAP = 400
WINDOW_S = 60.0
FASTEST_S, SLOWEST_S = 5, 90   # Sleeper renews its live stats every 4 s (s-maxage=4, seen 2026-12-07)
REFUSED_S = 600                # after a 429, live data stays at SLOWEST_S this long


def cpu_load() -> float:
    """The machine's 1-minute load per CPU (1.0 = fully busy); 0 where the OS doesn't report it (Windows)."""
    return os.getloadavg()[0] / (os.cpu_count() or 1) if hasattr(os, "getloadavg") else 0.0


SLEEPER_HOSTS = {"api.sleeper.app", "api.sleeper.com", "sleeper.com"}


class SleeperLimiter:
    """A sliding-window call budget with a lower cap for background calls."""

    def __init__(self, cap: int = CAP, background_cap: int = BACKGROUND_CAP, window_s: float = WINDOW_S, clock=time.monotonic, sleep=time.sleep, load=cpu_load) -> None:
        """Caps per window; `clock`, `sleep` and `load` are injectable for tests."""
        self.cap, self.background_cap, self.window_s = cap, background_cap, window_s
        self._clock, self._sleep, self._load = clock, sleep, load
        self._refused = float("-inf")
        self._calls: deque[float] = deque()
        self._lock = threading.Lock()
        self.waited = 0

    def acquire(self, background: bool = False) -> None:
        """Take one call from the budget, waiting while this priority's cap is used up."""
        cap = self.background_cap if background else self.cap
        while True:
            with self._lock:
                now = self._clock()
                while self._calls and self._calls[0] <= now - self.window_s:
                    self._calls.popleft()
                if len(self._calls) < cap:
                    self._calls.append(now)
                    return
                wait = self._calls[len(self._calls) - cap] + self.window_s - now
                self.waited += 1
            self._sleep(max(wait, 0.05))

    def used(self) -> int:
        """Calls made in the current window."""
        with self._lock:
            now = self._clock()
            return sum(1 for t in self._calls if t > now - self.window_s)

    def refused(self) -> None:
        """Sleeper answered 429 (too many calls): slow live data right down for REFUSED_S."""
        self._refused = self._clock()

    def live_ttl(self) -> float:
        """How many seconds live data may be reused right now: FASTEST_S over the free share of the call budget and of the
        CPU. More viewers make more calls, which lengthens this, so it settles below the cap by itself."""
        if self._clock() - self._refused < REFUSED_S:
            return SLOWEST_S
        free = (1 - self.used() / self.cap) * (1 - self._load())
        return min(SLOWEST_S, FASTEST_S / free) if free > 0 and self._load() < 1 else SLOWEST_S


LIMITER = SleeperLimiter()
_local = threading.local()


@contextmanager
def priority(background: bool):
    """Mark the Sleeper calls this thread makes inside the block as background (or not)."""
    old = getattr(_local, "background", False)
    _local.background = background
    try:
        yield
    finally:
        _local.background = old


class LimitedSession(requests.Session):
    """A requests session whose calls to a Sleeper host go through LIMITER (other hosts, e.g. ESPN, are not counted)."""

    def __init__(self) -> None:
        """Keep up to 32 connections per host open: news is asked 16 at once, requests' default keeps only 10."""
        super().__init__()
        self.mount("https://", requests.adapters.HTTPAdapter(pool_maxsize=32))

    def request(self, method, url, *args, **kwargs):
        """Wait for the Sleeper budget, then send the request."""
        if (urlsplit(str(url)).hostname or "") in SLEEPER_HOSTS:
            LIMITER.acquire(getattr(_local, "background", False))
            resp = super().request(method, url, *args, **kwargs)
            if resp.status_code == 429:
                LIMITER.refused()
            return resp
        return super().request(method, url, *args, **kwargs)
