"""Keeps the public demo awake, and puts its prepared results back when visitors have gone.

A free host puts a site to sleep after 15 minutes without a visit, and the next visitor then waits about a minute,
sometimes behind an error page. A small request to the site's own public address every few minutes prevents that."""
import os
import sqlite3
import threading
import time

import httpx

from . import db, settings

URL = os.environ.get("RENDER_EXTERNAL_URL", "").rstrip("/")
EVERY = 8 * 60  # seconds between requests
QUIET = 30 * 60  # seconds without a visitor before the results are put back
PING = "/api/public?awake"
state = {"visit": 0.0, "changed": False}


def seen(request) -> None:
    """Note a visitor. The host's health checks and our own requests don't count."""
    if request.url.path == "/api/public":
        return
    state["visit"] = time.monotonic()
    if request.method not in ("GET", "HEAD") and request.url.path.startswith("/api/"):
        state["changed"] = True


def restore() -> None:
    """Copy the prepared database over the live one. Its evidence files never change, so they stay."""
    source = sqlite3.connect(f"file:{settings.DEMO_DIR / 'online' / 'patrol.db'}?mode=ro", uri=True)
    live = db.connect()
    try:
        source.backup(live)
    finally:
        live.close()
        source.close()
    kept = {r["docx_path"] for r in db.rows("SELECT docx_path FROM notices")} | {r["pdf_path"] for r in db.rows("SELECT pdf_path FROM notices")}
    for f in settings.NOTICE_DIR.iterdir():
        if f.is_file() and f.name not in kept:
            f.unlink()


def step(get=httpx.get) -> None:
    if state["changed"] and time.monotonic() - state["visit"] > QUIET:
        restore()
        state["changed"] = False
    if URL:
        get(URL + PING, timeout=60)


def loop() -> None:
    while True:
        time.sleep(EVERY)
        try:
            step()
        except (httpx.HTTPError, sqlite3.Error, OSError) as e:
            print(f"Keeping the demo awake failed, will try again: {e}", flush=True)


def start() -> None:
    threading.Thread(target=loop, daemon=True, name="online").start()
