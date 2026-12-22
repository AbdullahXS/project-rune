from app.core.rate_limit import SlidingWindowLimiter


def test_blocks_after_limit_and_recovers():
    t = [0.0]
    lim = SlidingWindowLimiter(clock=lambda: t[0])
    assert all(lim.hit("k", 3)[0] for _ in range(3))
    allowed, retry = lim.hit("k", 3)
    assert not allowed and retry >= 1
    t[0] = 61.0
    assert lim.hit("k", 3)[0]


def test_keys_are_independent():
    lim = SlidingWindowLimiter(clock=lambda: 0.0)
    assert lim.hit("a", 1)[0]
    assert not lim.hit("a", 1)[0]
    assert lim.hit("b", 1)[0]
