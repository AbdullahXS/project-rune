"""Request counters in Prometheus text format. Per process: scrape each API process."""

from collections import defaultdict


class Metrics:
    def __init__(self) -> None:
        self.requests: dict[tuple[str, str, int], int] = defaultdict(int)
        self.seconds: dict[tuple[str, str], float] = defaultdict(float)

    def observe(self, method: str, route: str, status: int, seconds: float) -> None:
        self.requests[(method, route, status)] += 1
        self.seconds[(method, route)] += seconds

    def render(self, gauges: dict[str, int]) -> str:
        lines = ["# TYPE rune_http_requests_total counter"]
        for (method, route, status), count in sorted(self.requests.items()):
            labels = f'method="{method}",route="{route}",status="{status}"'
            lines.append(f"rune_http_requests_total{{{labels}}} {count}")
        lines.append("# TYPE rune_http_request_seconds_total counter")
        for (method, route), total in sorted(self.seconds.items()):
            labels = f'method="{method}",route="{route}"'
            lines.append(f"rune_http_request_seconds_total{{{labels}}} {total:.6f}")
        for name, value in gauges.items():
            lines += [f"# TYPE {name} gauge", f"{name} {value}"]
        return "\n".join(lines) + "\n"
