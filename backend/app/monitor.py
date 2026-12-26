"""Compares a new check with the last one and raises alerts when something important changed."""
import threading
import time
from datetime import datetime, timedelta

from . import db
from .correlate import shingles


def _first_ok(d: dict):
    return next((p for p in d["pages"] if p["outcome"] == "OK"), None)


def _payees(d: dict) -> set[str]:
    p = d["payment"]
    return {u["upi"] for u in p["upis"]} | set(p["bank_accounts"]) | set(p["wallets"])


def compare(old: dict, new: dict) -> list[dict]:
    out = []

    def changed(kind, severity, before, after, message):
        out.append({"kind": kind, "severity": severity, "before": before or "none", "after": after or "none", "message": message})

    def values(kind, severity, a, b, what):
        if set(a) != set(b) and (a or b):
            changed(kind, severity, ", ".join(sorted(a)), ", ".join(sorted(b)), f"{what} changed from {', '.join(sorted(a)) or 'none'} to {', '.join(sorted(b)) or 'none'}")

    o, n = old["pages"][0]["outcome"], new["pages"][0]["outcome"]
    if o != n:
        changed("Availability", "high" if n == "OK" else "medium", o, n, "The website is back online" if n == "OK" else f"The website can no longer be read: {n}")
    oa, na = set(old["net"]["dns"]["A"]), set(new["net"]["dns"]["A"])
    if oa and na and not oa & na:  # sharing any address is normal load balancing, not a move
        values("IP address", "medium", oa, na, "Server address")
    oh, nh = old["net"]["hosting"] or {}, new["net"]["hosting"] or {}
    if oh.get("org") and nh.get("org") and oh.get("asn") != nh.get("asn"):
        values("Hosting", "medium", [oh["org"]], [nh["org"]], "Hosting provider")
    for key, label in (("NS", "Name servers"), ("MX", "Mail servers")):
        if old["net"]["dns"][key] and new["net"]["dns"][key]:
            values("DNS records", "low", old["net"]["dns"][key], new["net"]["dns"][key], label)
    a, b = old["net"]["registration"]["registrar"], new["net"]["registration"]["registrar"]
    if a and b and a != b:
        values("Registrar", "medium", [a], [b], "Registrar")
    a, b = old["net"]["ssl"].get("fingerprint"), new["net"]["ssl"].get("fingerprint")
    if a and b and a != b:
        changed("SSL certificate", "low", a[:16], b[:16], f"New SSL certificate, issued by {new['net']['ssl']['issuer']}")
    if old["blacklist"]["status"] != new["blacklist"]["status"] and "Unknown" not in (old["blacklist"]["status"], new["blacklist"]["status"]):
        changed("Blacklist status", "high", old["blacklist"]["status"], new["blacklist"]["status"], f"Blacklist status is now {new['blacklist']['status']}")
    op, np = _first_ok(old), _first_ok(new)
    if op and np:
        x, y = shingles(op["text"]), shingles(np["text"])
        same = len(x & y) / len(x | y) if x | y else 1
        if same < 0.85:
            changed("Website content", "medium" if same > 0.4 else "high", op["title"], np["title"], f"{round((1 - same) * 100)}% of the front page wording changed")
        values("Payment identifiers", "high", _payees(old), _payees(new), "Payment identifiers")
        values("Payment gateway", "medium", {g["name"] for g in old["payment"]["gateways"]}, {g["name"] for g in new["payment"]["gateways"]}, "Payment gateway")
    before, after = ({r["domain"] for r in d["related"]["shared"]} for d in (old, new))
    if after - before:
        changed("Related domains", "medium", str(len(before)), str(len(after)), f"Newly linked domains: {', '.join(sorted(after - before)[:5])}")
    return out


def raise_alerts(site_id: int, changes: list[dict]) -> None:
    with db.tx() as con:
        con.executemany("INSERT INTO alerts(site_id,kind,severity,before,after,message,created_at) VALUES(?,?,?,?,?,?,?)",
                        [(site_id, c["kind"], c["severity"], c["before"], c["after"], c["message"], db.now()) for c in changes])


def due() -> list[int]:
    hours = db.get_setting("monitor_hours", 24)
    limit = (datetime.now(db.IST) - timedelta(hours=hours)).isoformat(timespec="seconds")
    return [s["id"] for s in db.rows("SELECT id FROM sites WHERE monitored=1 AND status IN ('done','failed') AND COALESCE(last_checked,'')<?", (limit,))]


def start(enqueue) -> None:
    def loop():
        while True:
            for sid in due():
                db.execute("UPDATE sites SET status='rechecking' WHERE id=?", (sid,))
                enqueue("recheck", sid)
            time.sleep(60)
    threading.Thread(target=loop, daemon=True, name="monitor").start()
