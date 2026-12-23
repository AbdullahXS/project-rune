"""Just enough semantic versioning for extension compatibility: `>=1.2.0 <2.0.0`."""

import operator
import re

_VERSION = re.compile(r"^(\d+)\.(\d+)\.(\d+)$")
_TERM = re.compile(r"^(>=|<=|>|<|=)(\d+\.\d+\.\d+)$")
_OPERATORS = {
    ">=": operator.ge,
    "<=": operator.le,
    ">": operator.gt,
    "<": operator.lt,
    "=": operator.eq,
}


def parse_version(value: str) -> tuple[int, int, int]:
    match = _VERSION.match(value)
    if not match:
        raise ValueError("versions look like 1.2.3")
    return tuple(int(p) for p in match.groups())  # type: ignore[return-value]


def parse_range(value: str) -> list[tuple[str, tuple[int, int, int]]]:
    terms = []
    for part in value.split():
        match = _TERM.match(part)
        if not match:
            raise ValueError("ranges look like >=1.0.0 <2.0.0")
        terms.append((match.group(1), parse_version(match.group(2))))
    if not terms:
        raise ValueError("empty version range")
    return terms


def satisfies(version: str, wanted: str) -> bool:
    have = parse_version(version)
    return all(_OPERATORS[op](have, bound) for op, bound in parse_range(wanted))
