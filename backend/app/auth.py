"""Accounts, sign-in, roles and sessions. Analysts investigate and review, officers also issue notices, admins also change settings."""
import hashlib
import hmac
import re
import secrets
import sqlite3
import time
from datetime import datetime, timedelta

from fastapi import Cookie, Depends, HTTPException

from . import db, settings

DEMO_PASSWORD = "patrol-demo"
RANK = {"analyst": 1, "officer": 2, "admin": 3}
_failures: dict[str, list[float]] = {}
_signups: list[float] = []


def hash_pw(pw: str, salt: bytes | None = None) -> str:
    salt = salt or secrets.token_bytes(16)
    return salt.hex() + "$" + hashlib.pbkdf2_hmac("sha256", pw.encode(), salt, 300_000).hex()


def check_pw(pw: str, stored: str) -> bool:
    return hmac.compare_digest(hash_pw(pw, bytes.fromhex(stored.split("$")[0])), stored)


_DUMMY = hash_pw("x")


def seed_users() -> None:
    if db.row("SELECT 1 x FROM users"):
        return
    if settings.DEMO_MODE:
        users = [("analyst", "Demo Analyst", "analyst", DEMO_PASSWORD), ("officer", "Demo Officer", "officer", DEMO_PASSWORD), ("admin", "Demo Admin", "admin", DEMO_PASSWORD)]
    else:
        pw = secrets.token_urlsafe(10)
        users = [("admin", "Administrator", "admin", pw)]
        print(f"\n  First run. Sign in as admin with password: {pw}\n", flush=True)
    for u, n, r, p in users:
        db.execute("INSERT INTO users(username,name,role,pw_hash) VALUES(?,?,?,?)", (u, n, r, hash_pw(p)))


def signup(name: str, username: str, password: str) -> dict:
    """Makes an analyst account, the lowest role. Outside demo mode an administrator must approve it before it can be used."""
    name, username = " ".join(name.split()), username.strip().lower()
    if not 2 <= len(name) <= 80:
        raise HTTPException(422, "Enter your full name.")
    if not re.fullmatch(r"[a-z0-9][a-z0-9._-]{2,31}", username):
        raise HTTPException(422, "Use 3 to 32 letters, numbers, dots or dashes for the username.")
    if not 8 <= len(password) <= 128:
        raise HTTPException(422, "Use a password of 8 to 128 characters.")
    if username in password.lower():
        raise HTTPException(422, "The password must not contain the username.")
    _signups[:] = [t for t in _signups if time.time() - t < 600]
    if len(_signups) >= (60 if settings.ONLINE else 10):
        raise HTTPException(429, "Too many new accounts. Wait ten minutes and try again.")
    try:
        db.execute("INSERT INTO users(username,name,role,pw_hash,approved) VALUES(?,?,'analyst',?,?)", (username, name, hash_pw(password), int(settings.DEMO_MODE)))
    except sqlite3.IntegrityError:
        raise HTTPException(409, "This username is taken. Choose another one.")
    _signups.append(time.time())
    return {"username": username, "approved": settings.DEMO_MODE}


def login(username: str, password: str) -> tuple[str, dict]:
    recent = [t for t in _failures.get(username, []) if time.time() - t < 300]
    practice = settings.ONLINE and username in RANK  # their password is public, so a stranger's wrong guesses must not lock them
    if len(recent) >= 8 and not practice:
        raise HTTPException(429, "Too many wrong attempts. Wait five minutes and try again.")
    u = db.row("SELECT * FROM users WHERE username=?", (username,))
    if not check_pw(password, u["pw_hash"] if u else _DUMMY) or not u:
        _failures[username] = recent + [time.time()]
        raise HTTPException(401, "The username or password is wrong.")
    if not u["approved"]:
        raise HTTPException(403, "This account is waiting for an administrator, or has been blocked. Ask an administrator to allow it.")
    _failures.pop(username, None)
    token = secrets.token_urlsafe(32)
    db.execute("DELETE FROM sessions WHERE expires_at<?", (db.now(),))
    db.execute("INSERT INTO sessions VALUES(?,?,?)", (hashlib.sha256(token.encode()).hexdigest(), u["id"], (datetime.now(db.IST) + timedelta(hours=12)).isoformat(timespec="seconds")))
    return token, u


def logout(token: str | None) -> None:
    if token:
        db.execute("DELETE FROM sessions WHERE token_hash=?", (hashlib.sha256(token.encode()).hexdigest(),))


def current(patrol_session: str | None = Cookie(None)) -> dict:
    u = db.row("SELECT u.id,u.username,u.name,u.role FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=? AND s.expires_at>? AND u.approved=1",
               (hashlib.sha256((patrol_session or "").encode()).hexdigest(), db.now()))
    if not u:
        raise HTTPException(401, "Sign in to continue.")
    return u


def need(role: str):
    def dep(user: dict = Depends(current)) -> dict:
        if RANK[user["role"]] < RANK[role]:
            raise HTTPException(403, f"This needs the {role} role.")
        return user
    return dep
