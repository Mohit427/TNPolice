"""Practice websites for demos. They are served on this computer only, under .test and .example names, which are reserved
and never exist on the internet. Their registration and hosting details are made up and are labelled as simulated."""
import io
import re
import threading
from datetime import date, timedelta
from functools import lru_cache
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import qrcode
import yaml

from . import settings

state = {"evolved": False}


@lru_cache
def _data() -> dict:
    return yaml.safe_load((settings.DEMO_DIR / "sites.yaml").read_text(encoding="utf-8"))


def site(host: str) -> dict | None:
    return _data()["sites"].get(host.lower().removeprefix("www."))


def resolver_rules() -> str:
    hosts = [h for h, s in _data()["sites"].items() if not s.get("dead")]
    return ", ".join(f"MAP {p}{h} 127.0.0.1:{settings.DEMO_PORT}" for h in hosts for p in ("", "www.")) or "MAP none.invalid 127.0.0.1"


def _facts(host: str) -> dict:
    s = site(host)
    return {**s, **(s.get("evolved") or {})} if state["evolved"] else s


def intel(host: str) -> dict:
    s = _facts(host)
    dead = bool(s.get("dead"))
    day = lambda n: (date.today() + timedelta(days=n)).isoformat() if n is not None else None
    age, ip = s.get("age_days"), s.get("ip")
    return {
        "simulated": True, "queried_domain": host.removeprefix("www."),
        "registration": {"source": "Simulated", "registrar": s.get("registrar"), "created": day(-age) if age is not None else None,
                         "expires": day(s.get("expires_in", 365 - (age or 0) % 365)), "updated": None, "status": s.get("domain_status", ["client transfer prohibited"]),
                         "abuse_email": s.get("abuse"), "contact_email": None, "registrant": s.get("registrant"), "nameservers": s.get("ns", [])},
        "dns": {"A": [ip] if ip and not dead else [], "AAAA": [], "CNAME": [], "NS": s.get("ns", []), "MX": s.get("mx", []), "TXT": []},
        "hosting": {"ip": ip, "asn": s.get("asn"), "org": s.get("org"), "country": s.get("country"), "prefix": None} if ip and not dead else None,
        "ssl": {"present": False, "valid": None, "error": "No HTTPS service", "issuer": None, "subject": None, "not_before": None, "not_after": None,
                "names": [], "fingerprint": None}}


def _render(host: str, path: str) -> tuple[int, str, bytes, dict]:
    s = _facts(host)
    if path.startswith("/qr/"):
        q = s["qr"][int(re.sub(r"\D", "", path) or 0)]
        buf = io.BytesIO()
        qrcode.make(q, box_size=6, border=3).save(buf, "PNG")
        return 200, "image/png", buf.getvalue(), {}
    if path in (s.get("redirects") or {}):
        return 302, "text/plain", b"", {"Location": s["redirects"][path]}
    page = (s.get("pages") or {}).get(path)
    if page is None:
        return s.get("status", 404), "text/html", (s.get("body") or "<h1>404</h1><p>Page not found</p>").encode(), {}
    accent, bg = s.get("accent", "#0b57a4"), s.get("bg", "#ffffff")
    nav = " ".join(f'<a href="{p}">{(v.get("nav") or "Home")}</a>' for p, v in s["pages"].items())
    html = f"""<!doctype html><html lang="en"><head><meta charset="utf-8"><title>{page['title']}</title><style>
body{{font:16px/1.55 Arial,sans-serif;margin:0;background:{bg};color:#1c1c1c}}header{{background:{accent};color:#fff;padding:18px 40px;display:flex;gap:28px;align-items:center}}
header b{{font-size:22px;margin-right:auto}}header a{{color:#fff}}main{{max-width:900px;margin:32px auto;padding:0 24px}}h1{{font-size:32px;line-height:1.2}}
form{{background:#f3f5f8;padding:22px;border-radius:6px;display:grid;gap:12px;max-width:420px}}label{{display:grid;gap:4px;font-size:14px}}input{{padding:9px;border:1px solid #9aa4b2}}
button,.btn{{background:{accent};color:#fff;border:0;padding:11px 18px;display:inline-block;text-decoration:none}}table{{border-collapse:collapse}}td,th{{border:1px solid #bbb;padding:7px 14px;text-align:left}}
footer{{color:#555;font-size:13px;margin:40px;border-top:1px solid #ccc;padding-top:12px}}</style>{page.get('head', '')}</head><body>
<header><b>{s['brand']}</b>{nav}</header><main>{page['html']}</main>
<footer>{s.get('footer', '')}</footer></body></html>"""
    return 200, "text/html; charset=utf-8", html.encode(), {}


class _Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        host = (self.headers.get("Host") or "").split(":")[0].lower().removeprefix("www.")
        s = site(host)
        code, ctype, body, extra = _render(host, self.path.split("?")[0]) if s else (404, "text/plain", b"unknown demo host", {})
        self.send_response(code)
        for k, v in {"Content-Type": ctype, "Content-Length": str(len(body)), **extra}.items():
            self.send_header(k, v)
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *_):
        pass


def start() -> ThreadingHTTPServer:
    srv = ThreadingHTTPServer(("127.0.0.1", settings.DEMO_PORT), _Handler)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    state["server"] = srv
    return srv
