"""Paid build credits, kept in SQLite on Fly's volume so they survive deploys.

A visitor (the browser's random id) buys packs of builds. Balance = builds
paid for - builds started (a build cancelled before it
started is given back). Each payment id is counted once, however often the
browser or the webhook reports it.

Builds live in the API's memory, so a deploy or restart cuts off every
build still queued or running, and the visitor gets nothing for the build
they paid for. So each spent build is marked finished when its job ends,
and when the API opens the store again, builds spent but never finished are
given back (see give_back_unfinished).
"""

import sqlite3
import threading
import time
from pathlib import Path

SCHEMA = """
create table if not exists orders (
  order_id text primary key, visitor text not null, pack text not null,
  builds integer not null, amount integer not null, created real not null
);
create table if not exists payments (
  payment_id text primary key, order_id text not null references orders,
  visitor text not null, builds integer not null, created real not null
);
create table if not exists uses (
  job_id text primary key, visitor text not null, created real not null,
  finished real
);
"""


class CreditStore:
    def __init__(self, path: Path):
        Path(path).parent.mkdir(parents=True, exist_ok=True)
        self._db = sqlite3.connect(str(path), check_same_thread=False, isolation_level=None)
        self._db.execute("pragma journal_mode=wal")
        self._db.executescript(SCHEMA)
        self._add_finished_column()
        self._lock = threading.Lock()

    def _add_finished_column(self) -> None:
        """Stores made before builds were marked finished have no `finished`
        column. Those builds ended long ago, so they count as finished:
        otherwise the first open after this change would give them all back."""
        columns = {row[1] for row in self._db.execute("pragma table_info(uses)")}
        if "finished" in columns:
            return
        self._db.execute("begin immediate")
        try:
            self._db.execute("alter table uses add column finished real")
            self._db.execute("update uses set finished = created")
            self._db.execute("commit")
        except Exception:
            self._db.execute("rollback")
            raise

    def add_order(self, order_id: str, visitor: str, pack: str, builds: int, amount: int) -> None:
        with self._lock:
            self._db.execute(
                "insert into orders values (?, ?, ?, ?, ?, ?)",
                (order_id, visitor, pack, builds, amount, time.time()),
            )

    def order(self, order_id: str) -> dict | None:
        with self._lock:
            row = self._db.execute(
                "select visitor, pack, builds, amount from orders where order_id = ?", (order_id,)
            ).fetchone()
        if row is None:
            return None
        return dict(zip(("visitor", "pack", "builds", "amount"), row, strict=True))

    def record_payment(self, payment_id: str, order_id: str) -> bool:
        """Adds the order's builds to its visitor. False when this payment was
        already counted or the order is unknown."""
        order = self.order(order_id)
        if order is None:
            return False
        with self._lock:
            cursor = self._db.execute(
                "insert or ignore into payments values (?, ?, ?, ?, ?)",
                (payment_id, order_id, order["visitor"], order["builds"], time.time()),
            )
        return cursor.rowcount == 1

    def balance(self, visitor: str) -> int:
        if not visitor:
            return 0
        with self._lock:
            paid = self._db.execute(
                "select coalesce(sum(builds), 0) from payments where visitor = ?", (visitor,)
            ).fetchone()[0]
            used = self._db.execute(
                "select count(*) from uses where visitor = ?", (visitor,)
            ).fetchone()[0]
        return paid - used

    def use(self, visitor: str, job_id: str) -> bool:
        """Spend one build, atomically. False when there is none left."""
        with self._lock:
            self._db.execute("begin immediate")
            try:
                paid = self._db.execute(
                    "select coalesce(sum(builds), 0) from payments where visitor = ?", (visitor,)
                ).fetchone()[0]
                used = self._db.execute(
                    "select count(*) from uses where visitor = ?", (visitor,)
                ).fetchone()[0]
                if paid - used <= 0:
                    self._db.execute("rollback")
                    return False
                self._db.execute(
                    "insert into uses (job_id, visitor, created) values (?, ?, ?)",
                    (job_id, visitor, time.time()),
                )
                self._db.execute("commit")
                return True
            except Exception:
                self._db.execute("rollback")
                raise

    def refund(self, job_id: str) -> bool:
        """Give back the build spent on job_id. False when none was spent on it
        or it was already given back."""
        with self._lock:
            cursor = self._db.execute("delete from uses where job_id = ?", (job_id,))
        return cursor.rowcount == 1

    def finish(self, job_id: str) -> None:
        """The build spent on job_id has ended (succeeded, failed or was
        cancelled), so it stays spent across restarts."""
        with self._lock:
            self._db.execute(
                "update uses set finished = ? where job_id = ? and finished is null",
                (time.time(), job_id),
            )

    def give_back_unfinished(self) -> list[str]:
        """Give back every build spent on a job that never ended. Call only
        when no build can be running, as when the API opens the store after
        a start: jobs live in memory, so such a job was cut off by a deploy
        or restart. Returns the job ids given back."""
        with self._lock:
            self._db.execute("begin immediate")
            try:
                rows = self._db.execute("select job_id from uses where finished is null").fetchall()
                self._db.execute("delete from uses where finished is null")
                self._db.execute("commit")
            except Exception:
                self._db.execute("rollback")
                raise
        return [job_id for (job_id,) in rows]

    def restore(self, payment_id: str, visitor: str) -> int | None:
        """Move every build bought by the payer of payment_id, used and
        unused, to visitor (a new browser or device). Returns the new
        balance, or None when there is no such payment."""
        if not visitor:
            return None
        with self._lock:
            row = self._db.execute(
                "select visitor from payments where payment_id = ?", (payment_id,)
            ).fetchone()
            if row is None:
                return None
            old = row[0]
            if old != visitor:
                self._db.execute("begin immediate")
                try:
                    for table in ("orders", "payments", "uses"):
                        self._db.execute(
                            f"update {table} set visitor = ? where visitor = ?", (visitor, old)
                        )
                    self._db.execute("commit")
                except Exception:
                    self._db.execute("rollback")
                    raise
        return self.balance(visitor)
