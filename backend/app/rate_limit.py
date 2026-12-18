import ipaddress
import time
from typing import Optional

from fastapi import Request

_TRUSTED_PROXY_NETWORKS = (
    ipaddress.ip_network("127.0.0.0/8"),
    ipaddress.ip_network("10.0.0.0/8"),
    ipaddress.ip_network("172.16.0.0/12"),
    ipaddress.ip_network("192.168.0.0/16"),
    ipaddress.ip_network("::1/128"),
    ipaddress.ip_network("fc00::/7"),
)


class SlidingWindowLimiter:
    """In-memory sliding window rate limiter keyed by client identifier."""

    def __init__(self, max_attempts: int, window_seconds: float) -> None:
        self.max_attempts = max_attempts
        self.window_seconds = window_seconds
        self._attempts: dict[str, list[float]] = {}

    def _prune(self, now: float) -> None:
        cutoff = now - self.window_seconds
        for key in list(self._attempts.keys()):
            recent = [ts for ts in self._attempts[key] if ts > cutoff]
            if recent:
                self._attempts[key] = recent
            else:
                del self._attempts[key]

    def is_limited(self, key: str, now: Optional[float] = None) -> bool:
        current = time.monotonic() if now is None else now
        self._prune(current)
        return len(self._attempts.get(key, [])) >= self.max_attempts

    def record(self, key: str, now: Optional[float] = None) -> None:
        current = time.monotonic() if now is None else now
        self._prune(current)
        entries = self._attempts.setdefault(key, [])
        entries.append(current)

    def reset(self, key: str) -> None:
        self._attempts.pop(key, None)

    def clear(self) -> None:
        self._attempts.clear()


def _is_trusted_proxy(host: str) -> bool:
    try:
        addr = ipaddress.ip_address(host)
    except ValueError:
        return False
    return any(addr in net for net in _TRUSTED_PROXY_NETWORKS)


def get_client_ip(request: Request) -> str:
    """Return client IP, trusting X-Real-IP only from private/loopback proxies."""
    peer_host = request.client.host if request.client else "unknown"
    if peer_host != "unknown" and _is_trusted_proxy(peer_host):
        real_ip = (request.headers.get("x-real-ip") or "").strip()
        if real_ip:
            return real_ip
    return peer_host
