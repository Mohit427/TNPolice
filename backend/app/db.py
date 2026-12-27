"""SQLite storage. One file on disk, no server to install."""
import hashlib
import json
import sqlite3
import threading
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone

from . import settings

IST = timezone(timedelta(hours=5, minutes=30))
_write_lock = threading.RLock()

SCHEMA = """
CREATE TABLE IF NOT EXISTS users(
  id INTEGER PRIMARY KEY, username TEXT UNIQUE NOT NULL, name TEXT NOT NULL,
  role TEXT NOT NULL CHECK(role IN ('analyst','officer','admin')), pw_hash TEXT NOT NULL,
  approved INTEGER NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS sessions(
  token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), expires_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, value TEXT NOT NULL);

CREATE TABLE IF NOT EXISTS imports(
  id INTEGER PRIMARY KEY, filename TEXT, sha256 TEXT, rows INTEGER, added INTEGER, skipped INTEGER,
  mapping TEXT, created_at TEXT, created_by TEXT);
CREATE TABLE IF NOT EXISTS complaints(
  id INTEGER PRIMARY KEY, complaint_id TEXT UNIQUE NOT NULL, import_id INTEGER REFERENCES imports(id),
  reported_on TEXT, category TEXT, subcategory TEXT, district TEXT, amount REAL,
  narrative TEXT NOT NULL DEFAULT '', suspect TEXT NOT NULL DEFAULT '{}',
  ai_summary TEXT, extraction TEXT, created_at TEXT);
CREATE TABLE IF NOT EXISTS indicators(
  id INTEGER PRIMARY KEY, type TEXT NOT NULL, value TEXT NOT NULL, norm TEXT NOT NULL,
  first_seen TEXT, last_seen TEXT, UNIQUE(type, norm));
CREATE TABLE IF NOT EXISTS indicator_sources(
  id INTEGER PRIMARY KEY, indicator_id INTEGER NOT NULL REFERENCES indicators(id),
  complaint_id INTEGER NOT NULL REFERENCES complaints(id), field TEXT, method TEXT,
  confidence REAL, context TEXT, UNIQUE(indicator_id, complaint_id));

CREATE TABLE IF NOT EXISTS domain_intel(
  domain TEXT PRIMARY KEY, status TEXT NOT NULL, category TEXT, source TEXT, reference TEXT,
  notes TEXT, action_taken TEXT, action_date TEXT, updated_at TEXT);
CREATE TABLE IF NOT EXISTS known_infra(
  id INTEGER PRIMARY KEY, kind TEXT, value TEXT, domain TEXT, source TEXT, seen_on TEXT,
  UNIQUE(kind, value, domain));
CREATE TABLE IF NOT EXISTS blacklist_sources(
  id INTEGER PRIMARY KEY, name TEXT UNIQUE, kind TEXT, location TEXT, reliability INTEGER,
  default_status TEXT, enabled INTEGER, last_sync TEXT, entries INTEGER DEFAULT 0, note TEXT);
CREATE TABLE IF NOT EXISTS blacklist_entries(
  id INTEGER PRIMARY KEY, source_id INTEGER NOT NULL REFERENCES blacklist_sources(id) ON DELETE CASCADE,
  value TEXT NOT NULL, status TEXT NOT NULL, reason TEXT, category TEXT, listed_at TEXT,
  UNIQUE(source_id, value));
CREATE INDEX IF NOT EXISTS bl_value ON blacklist_entries(value);

CREATE TABLE IF NOT EXISTS rules(
  id TEXT PRIMARY KEY, grp TEXT, name TEXT, weight REAL, enabled INTEGER, kind TEXT, target TEXT,
  patterns TEXT, params TEXT, position INTEGER, custom INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS categories(
  name TEXT PRIMARY KEY, kind TEXT, keywords TEXT, notice_template TEXT, position INTEGER, custom INTEGER DEFAULT 0);

CREATE TABLE IF NOT EXISTS sites(
  id INTEGER PRIMARY KEY, url TEXT NOT NULL, key TEXT UNIQUE NOT NULL, host TEXT, domain TEXT, kind TEXT,
  status TEXT NOT NULL DEFAULT 'queued', monitored INTEGER NOT NULL DEFAULT 0,
  current_run INTEGER, verification TEXT NOT NULL DEFAULT 'Pending', final_type TEXT, final_fraud TEXT,
  remarks TEXT, reviewed_by TEXT, reviewed_at TEXT, reviewed_run INTEGER, availability TEXT, last_checked TEXT, created_at TEXT, error TEXT, origin TEXT);
CREATE TABLE IF NOT EXISTS runs(
  id INTEGER PRIMARY KEY, site_id INTEGER NOT NULL REFERENCES sites(id), kind TEXT, started_at TEXT,
  finished_at TEXT, data TEXT NOT NULL DEFAULT '{}', score REAL, percentage REAL, payment_score REAL, level TEXT,
  ai_type TEXT, ai_fraud TEXT, ai_confidence REAL);
CREATE TABLE IF NOT EXISTS trace(
  id INTEGER PRIMARY KEY, run_id INTEGER NOT NULL REFERENCES runs(id), at TEXT, step TEXT, status TEXT, detail TEXT);
CREATE TABLE IF NOT EXISTS flags(
  id INTEGER PRIMARY KEY, run_id INTEGER NOT NULL REFERENCES runs(id), rule_id TEXT, grp TEXT, name TEXT,
  weight REAL, reason TEXT, evidence TEXT, officer_state TEXT NOT NULL DEFAULT 'unreviewed');
CREATE TABLE IF NOT EXISTS evidence(
  id INTEGER PRIMARY KEY, run_id INTEGER NOT NULL REFERENCES runs(id), kind TEXT, path TEXT, sha256 TEXT,
  url TEXT, captured_at TEXT);
CREATE TABLE IF NOT EXISTS reviews(
  id INTEGER PRIMARY KEY, site_id INTEGER NOT NULL REFERENCES sites(id), run_id INTEGER, decision TEXT,
  final_type TEXT, final_fraud TEXT, remarks TEXT, supporting TEXT, by_user TEXT, at TEXT);
CREATE TABLE IF NOT EXISTS notices(
  id INTEGER PRIMARY KEY, site_id INTEGER NOT NULL REFERENCES sites(id), ref TEXT, template TEXT, addressee TEXT,
  docx_path TEXT, pdf_path TEXT, docx_sha256 TEXT, pdf_sha256 TEXT, created_by TEXT, created_at TEXT, sent_by TEXT, sent_at TEXT);
CREATE TABLE IF NOT EXISTS alerts(
  id INTEGER PRIMARY KEY, site_id INTEGER NOT NULL REFERENCES sites(id), kind TEXT, severity TEXT, before TEXT,
  after TEXT, message TEXT, created_at TEXT, ack_by TEXT, ack_at TEXT);
CREATE TABLE IF NOT EXISTS audit(
  id INTEGER PRIMARY KEY, at TEXT, username TEXT, action TEXT, target TEXT, detail TEXT, prev_hash TEXT, hash TEXT);
"""


def now() -> str:
    return datetime.now(IST).isoformat(timespec="seconds")


def connect() -> sqlite3.Connection:
    con = sqlite3.connect(settings.DB_PATH, timeout=30, check_same_thread=False)
    con.row_factory = sqlite3.Row
    con.execute("PRAGMA foreign_keys=ON")
    con.execute("PRAGMA journal_mode=WAL")
    return con


@contextmanager
def tx():
    """A write transaction. Writers are serialised so background jobs and requests never collide."""
    with _write_lock:
        con = connect()
        try:
            yield con
            con.commit()
        except BaseException:
            con.rollback()
            raise
        finally:
            con.close()


def rows(sql: str, args=()) -> list[dict]:
    con = connect()
    try:
        return [dict(r) for r in con.execute(sql, args).fetchall()]
    finally:
        con.close()


def row(sql: str, args=()) -> dict | None:
    r = rows(sql, args)
    return r[0] if r else None


def execute(sql: str, args=()) -> int:
    with tx() as con:
        return con.execute(sql, args).lastrowid


def get_setting(key: str, default=None):
    r = row("SELECT value FROM settings WHERE key=?", (key,))
    return json.loads(r["value"]) if r else default


def set_setting(key: str, value) -> None:
    execute("INSERT INTO settings VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
            (key, json.dumps(value)))


def _audit_hash(prev, at, username, action, target, detail) -> str:
    return hashlib.sha256(json.dumps([prev, at, username, action, target, detail]).encode()).hexdigest()


def audit(username: str, action: str, target: str = "", detail: str = "") -> None:
    """Append to the audit log. Each entry hashes the previous one, so an edit breaks the chain."""
    with tx() as con:
        last = con.execute("SELECT hash FROM audit ORDER BY id DESC LIMIT 1").fetchone()
        prev, at = (last["hash"] if last else "0" * 64), now()
        con.execute("INSERT INTO audit(at,username,action,target,detail,prev_hash,hash) VALUES(?,?,?,?,?,?,?)",
                    (at, username, action, target, detail, prev,
                     _audit_hash(prev, at, username, action, target, detail)))


def verify_audit() -> dict:
    prev = "0" * 64
    entries = rows("SELECT * FROM audit ORDER BY id")
    for e in entries:
        good = _audit_hash(prev, e["at"], e["username"], e["action"], e["target"], e["detail"])
        if e["prev_hash"] != prev or e["hash"] != good:
            return {"ok": False, "entries": len(entries), "broken_at": e["id"]}
        prev = e["hash"]
    return {"ok": True, "entries": len(entries), "broken_at": None}


def init() -> None:
    with tx() as con:
        con.executescript(SCHEMA)
        if "approved" not in [c[1] for c in con.execute("PRAGMA table_info(users)")]:  # databases made before sign-up existed
            con.execute("ALTER TABLE users ADD COLUMN approved INTEGER NOT NULL DEFAULT 1")
