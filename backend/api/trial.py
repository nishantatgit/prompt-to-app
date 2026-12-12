"""Free trial builds on Vyskar's own Anthropic key, for people without one.

Off unless FREE_TRIAL_BUILDS is above 0. Then:
- each person gets FREE_TRIAL_BUILDS builds; a person is the browser's
  random visitor id, and an IP address gets three times that, since offices
  and colleges share one
- all trial builds together stop at FREE_TRIAL_DAILY_CAP a day (UTC)
- feedback earns a person bonus builds once, and an IP address at most three
  such bonuses a day (UTC), so made-up visitor ids can't get around its limit
- databases of trial apps are deleted after TRIAL_DATABASE_HOURS, because
  the free Supabase plan allows only two

Counts are kept in a JSON file next to the workspaces. Fly has no volume
here, so a deploy resets them; the spending limit on the Anthropic account
is the hard cap behind this.
"""

import json
import threading
import time
from dataclasses import dataclass
from pathlib import Path

from api.env import env_int

IP_MULTIPLIER = 3
# Feedback bonuses one network address may earn per UTC day: three people's
# worth, like its free builds. A visitor id is just a header, so without this
# one address could make up new ids and earn bonus builds past its IP limit
# until the daily cap ran out.
BONUS_GRANTS_PER_IP_PER_DAY = IP_MULTIPLIER
TRIAL_DATABASE_HOURS = 24


@dataclass(frozen=True)
class TrialConfig:
    builds_per_person: int = 0
    daily_cap: int = 50

    @property
    def enabled(self) -> bool:
        return self.builds_per_person > 0

    @classmethod
    def from_env(cls) -> "TrialConfig":
        return cls(
            builds_per_person=env_int("FREE_TRIAL_BUILDS", 0),
            daily_cap=env_int("FREE_TRIAL_DAILY_CAP", 50),
        )


def _today(now: float) -> str:
    return time.strftime("%Y-%m-%d", time.gmtime(now))


class TrialLedger:
    """Who used how many trial builds, and which trial databases exist."""

    def __init__(self, path: Path):
        self.path = Path(path)
        self._lock = threading.Lock()
        self._data = self._load()

    def _load(self) -> dict:
        try:
            data = json.loads(self.path.read_text())
        except (OSError, ValueError):
            data = {}
        data.setdefault("visitors", {})
        data.setdefault("ips", {})
        data.setdefault("days", {})
        data.setdefault("databases", [])
        data.setdefault("bonus", {})  # visitor: extra builds, earned once by feedback
        # Bonuses granted per IP today, so only one day of addresses is kept.
        if not isinstance(data.get("bonus_ips"), dict):
            data["bonus_ips"] = {}
        data["bonus_ips"].setdefault("day", "")
        data["bonus_ips"].setdefault("counts", {})
        return data

    def _save(self) -> None:
        self.path.parent.mkdir(parents=True, exist_ok=True)
        tmp = self.path.with_suffix(".tmp")
        tmp.write_text(json.dumps(self._data))
        tmp.replace(self.path)

    def builds_left(
        self, config: TrialConfig, visitor: str, ip: str, now: float | None = None
    ) -> int:
        """Trial builds this person may still start now; 0 when off or used up."""
        if not config.enabled or not visitor:
            return 0
        now = time.time() if now is None else now
        with self._lock:
            return self._left(config, visitor, ip, now)

    def _left(self, config: TrialConfig, visitor: str, ip: str, now: float) -> int:
        """builds_left, for a caller that holds the lock."""
        used = self._data["visitors"].get(visitor, 0)
        by_ip = self._data["ips"].get(ip, 0)
        today = self._data["days"].get(_today(now), 0)
        bonus = self._data["bonus"].get(visitor, 0)
        return max(
            0,
            min(
                config.builds_per_person + bonus - used,
                config.builds_per_person * IP_MULTIPLIER + bonus - by_ip,
                config.daily_cap - today,
            ),
        )

    def claim_build(
        self, config: TrialConfig, visitor: str, ip: str, now: float | None = None
    ) -> bool:
        """Spend one trial build, atomically. False when there is none left.

        Checking builds_left and then calling record_build lets two requests
        at once (a double tap, two tabs) both pass the check and overspend a
        person's builds or the daily cap. This checks and records together."""
        if not config.enabled or not visitor:
            return False
        now = time.time() if now is None else now
        with self._lock:
            if self._left(config, visitor, ip, now) <= 0:
                return False
            self._count(visitor, ip, now)
            return True

    def bonus_used(self, visitor: str) -> bool:
        with self._lock:
            return visitor in self._data["bonus"]

    def _bonus_grants_today(self, ip: str, now: float) -> int:
        """Bonuses this IP earned today, for a caller that holds the lock."""
        table = self._data["bonus_ips"]
        if table["day"] != _today(now):
            return 0
        return table["counts"].get(ip, 0)

    def bonus_available(self, visitor: str, ip: str, now: float | None = None) -> bool:
        """Whether feedback would earn this visitor a bonus now."""
        if not visitor:
            return False
        now = time.time() if now is None else now
        with self._lock:
            return (
                visitor not in self._data["bonus"]
                and self._bonus_grants_today(ip, now) < BONUS_GRANTS_PER_IP_PER_DAY
            )

    def grant_bonus(self, visitor: str, builds: int, ip: str, now: float | None = None) -> bool:
        """Extra free builds, once per visitor and a few times a day per IP.
        False when not given."""
        if not visitor or builds <= 0:
            return False
        now = time.time() if now is None else now
        with self._lock:
            if visitor in self._data["bonus"]:
                return False
            if self._bonus_grants_today(ip, now) >= BONUS_GRANTS_PER_IP_PER_DAY:
                return False
            table = self._data["bonus_ips"]
            if table["day"] != _today(now):
                table["day"], table["counts"] = _today(now), {}
            table["counts"][ip] = table["counts"].get(ip, 0) + 1
            self._data["bonus"][visitor] = builds
            self._save()
            return True

    def record_build(self, visitor: str, ip: str, now: float | None = None) -> None:
        now = time.time() if now is None else now
        with self._lock:
            self._count(visitor, ip, now)

    def _count(self, visitor: str, ip: str, now: float) -> None:
        """One more trial build, for a caller that holds the lock."""
        for table, key in (("visitors", visitor), ("ips", ip), ("days", _today(now))):
            self._data[table][key] = self._data[table].get(key, 0) + 1
        self._save()

    def record_database(self, name: str, now: float | None = None) -> None:
        if not name:
            return
        now = time.time() if now is None else now
        with self._lock:
            self._data["databases"].append({"name": name, "created": now})
            self._save()

    def expired_databases(self, now: float | None = None) -> list[str]:
        now = time.time() if now is None else now
        cutoff = now - TRIAL_DATABASE_HOURS * 3600
        with self._lock:
            return [d["name"] for d in self._data["databases"] if d["created"] <= cutoff]

    def forget_database(self, name: str) -> None:
        with self._lock:
            self._data["databases"] = [d for d in self._data["databases"] if d["name"] != name]
            self._save()


def sweep_databases(ledger: TrialLedger, delete, now: float | None = None) -> list[str]:
    """Delete trial databases older than TRIAL_DATABASE_HOURS. A failed delete
    is kept to try again next time. Returns the names deleted."""
    deleted = []
    for name in ledger.expired_databases(now):
        try:
            delete(name)
        except Exception:
            continue
        ledger.forget_database(name)
        deleted.append(name)
    return deleted
