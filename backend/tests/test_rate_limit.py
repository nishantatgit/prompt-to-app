import pytest
from fastapi import HTTPException
from starlette.requests import Request

from api import limits


class Clock:
    def __init__(self):
        self.now = 1000.0

    def __call__(self):
        return self.now


@pytest.fixture
def clock(monkeypatch):
    c = Clock()
    monkeypatch.setattr(limits.time, "monotonic", c)
    monkeypatch.setattr(limits, "BUILDS_PER_HOUR", 3)
    limits._hits.clear()
    yield c
    limits._hits.clear()


def request(ip="1.2.3.4", fly_ip=None):
    headers = [(b"fly-client-ip", fly_ip.encode())] if fly_ip else []
    return Request({"type": "http", "headers": headers, "client": (ip, 5000)})


def test_allows_builds_up_to_the_limit_then_refuses(clock):
    for _ in range(3):
        limits.check_rate_limit(request())
    with pytest.raises(HTTPException) as error:
        limits.check_rate_limit(request())
    assert error.value.status_code == 429
    assert error.value.headers["Retry-After"] == "3600"
    assert error.value.detail == "Too many builds from your network. Try again in 60 minutes."


def test_whole_minutes_are_not_rounded_up_an_extra_minute(clock):
    for _ in range(3):
        limits.check_rate_limit(request())
    clock.now += 3600 - 120  # the first build leaves the window in exactly 2 minutes
    with pytest.raises(HTTPException) as error:
        limits.check_rate_limit(request())
    assert error.value.headers["Retry-After"] == "120"
    assert error.value.detail.endswith("Try again in 2 minutes.")


def test_under_a_minute_says_one_minute(clock):
    for _ in range(3):
        limits.check_rate_limit(request())
    clock.now += 3600 - 20
    with pytest.raises(HTTPException) as error:
        limits.check_rate_limit(request())
    assert error.value.headers["Retry-After"] == "20"
    assert error.value.detail.endswith("Try again in 1 minute.")


def test_a_build_is_allowed_again_once_the_oldest_leaves_the_window(clock):
    for _ in range(3):
        limits.check_rate_limit(request())
        clock.now += 10
    clock.now = 1000.0 + 3601
    limits.check_rate_limit(request())  # does not raise


def test_networks_are_counted_separately_by_fly_client_ip(clock):
    for _ in range(3):
        limits.check_rate_limit(request(fly_ip="9.9.9.9"))
    limits.check_rate_limit(request(fly_ip="8.8.8.8"))  # another network, not limited
    with pytest.raises(HTTPException):
        limits.check_rate_limit(request(ip="1.1.1.1", fly_ip="9.9.9.9"))


def test_networks_with_no_recent_build_are_forgotten(clock):
    limits.check_rate_limit(request(fly_ip="5.5.5.5"))
    clock.now += 3601
    limits.check_rate_limit(request(fly_ip="6.6.6.6"))
    assert set(limits._hits) == {"6.6.6.6"}


@pytest.mark.parametrize(
    ("seconds", "text"),
    [(1, "1 minute"), (60, "1 minute"), (61, "2 minutes"), (120, "2 minutes"), (3600, "60 minutes")],
)
def test_wait_message(seconds, text):
    assert limits.wait_message(seconds).endswith(f"Try again in {text}.")


def test_hourly_counter_refuses_past_the_limit_and_does_not_count_refusals():
    counter = limits.HourlyCounter()
    assert counter.allow("1.1.1.1", 2, now=0.0)
    assert counter.allow("1.1.1.1", 2, now=10.0)
    assert not counter.allow("1.1.1.1", 2, now=20.0)
    assert counter.allow("2.2.2.2", 2, now=20.0)  # another network
    # The oldest try leaves the window; the refused one was never counted.
    assert counter.allow("1.1.1.1", 2, now=3601.0)
    assert not counter.allow("1.1.1.1", 2, now=3602.0)


def test_hourly_counter_forgets_networks_with_no_recent_try():
    counter = limits.HourlyCounter()
    counter.allow("5.5.5.5", 3, now=0.0)
    counter.allow("6.6.6.6", 3, now=3000.0)
    counter.allow("7.7.7.7", 3, now=3601.0)
    assert counter.keys() == {"6.6.6.6", "7.7.7.7"}
    counter.clear()
    assert counter.keys() == set()


def test_ipv4_addresses_are_their_own_network():
    assert limits.client_ip(request(fly_ip="9.9.9.9")) == "9.9.9.9"
    assert limits.client_ip(request(ip="127.0.0.1")) == "127.0.0.1"


def test_ipv6_addresses_count_by_their_64():
    a = limits.client_ip(request(fly_ip="2405:201:abcd:12:1111:2222:3333:4444"))
    b = limits.client_ip(request(fly_ip="2405:201:abcd:12:9999:8888:7777:6666"))
    other = limits.client_ip(request(fly_ip="2405:201:abcd:13::1"))
    assert a == b == "2405:201:abcd:12::/64"
    assert other != a


def test_ipv4_mapped_ipv6_counts_as_the_ipv4_address():
    assert limits.client_ip(request(fly_ip="::ffff:9.9.9.9")) == "9.9.9.9"


def test_something_that_is_not_an_address_is_kept_as_given():
    assert limits.client_ip(request(fly_ip="not-an-ip")) == "not-an-ip"
    assert limits.network_key("unknown") == "unknown"


def test_new_ipv6_addresses_in_one_64_share_the_build_limit(clock):
    for n in range(3):
        limits.check_rate_limit(request(fly_ip=f"2405:201:abcd:12::{n + 1}"))
    with pytest.raises(HTTPException):
        limits.check_rate_limit(request(fly_ip="2405:201:abcd:12::99"))
    limits.check_rate_limit(request(fly_ip="2405:201:abcd:99::1"))  # another line, not limited
