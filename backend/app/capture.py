"""Opens a page in an isolated browser, records what happened and stores hashed evidence.

Passive by design: only GET, HEAD and OPTIONS requests leave the browser, so a form can never be submitted, a payment can
never be made, and nothing is typed. Downloads, pop-ups and addresses inside the private network are blocked.
"""
import hashlib
import io
import ipaddress
import os
import re
import shutil
import socket
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlsplit

import zxingcpp
from PIL import Image
from playwright.sync_api import Error as PWError, TimeoutError as PWTimeout, sync_playwright

from . import db, demo, settings
from .domains import host_of, registered, social_platform

SAFE_METHODS = {"GET", "HEAD", "OPTIONS"}
MAX_TEXT = 20000

PAGE_JS = """() => {
  const abs = u => { try { return new URL(u, location.href).href } catch { return u } };
  const label = i => (i.labels && i.labels[0] ? i.labels[0].innerText : '') || i.getAttribute('aria-label') || i.placeholder || '';
  const inputs = f => [...f.querySelectorAll('input,select,textarea')].filter(i => i.type !== 'hidden')
      .map(i => ({type: i.type || i.tagName.toLowerCase(), name: i.name || i.id || '', label: label(i).trim().slice(0, 80)}));
  const forms = [...document.forms].map(f => ({action: abs(f.getAttribute('action') || ''), method: f.method, inputs: inputs(f),
      buttons: [...f.querySelectorAll('button,input[type=submit]')].map(b => (b.innerText || b.value || '').trim().slice(0, 60))}));
  const loose = [...document.querySelectorAll('input,select,textarea')].filter(i => !i.form && i.type !== 'hidden')
      .map(i => ({type: i.type || i.tagName.toLowerCase(), name: i.name || i.id || '', label: label(i).trim().slice(0, 80)}));
  if (loose.length) forms.push({action: '', method: 'script', inputs: loose, buttons: []});
  const meta = {}; document.querySelectorAll('meta[name],meta[property]').forEach(m => meta[m.name || m.getAttribute('property')] = (m.content || '').slice(0, 300));
  return {title: document.title, text: (document.body ? document.body.innerText : ''), forms, meta, lang: document.documentElement.lang,
    links: [...document.querySelectorAll('a[href]')].slice(0, 400).map(a => ({href: abs(a.getAttribute('href')), text: (a.innerText || a.title || '').trim().slice(0, 80)})),
    frames: [...document.querySelectorAll('iframe[src]')].map(f => abs(f.getAttribute('src'))),
    scripts: [...document.querySelectorAll('script[src]')].map(s => abs(s.getAttribute('src'))),
    images: [...document.querySelectorAll('img')].slice(0, 100).map(i => ({src: abs(i.getAttribute('src') || '').slice(0, 300), alt: (i.alt || '').slice(0, 80)})),
    generator: (document.querySelector('meta[name=generator]') || {}).content || ''};
}"""

NET_ERRORS = [("ERR_NAME_NOT_RESOLVED", "DNS resolution failure"), ("ERR_TIMED_OUT", "Timeout"), ("ERR_CONNECTION_TIMED_OUT", "Timeout"),
              ("ERR_CERT", "Page unavailable (certificate error)"), ("ERR_BLOCKED_BY_CLIENT", "Blocked by safety rules"),
              ("ERR_ABORTED", "Page unavailable (download or aborted)")]
CAPTCHA = r"captcha|verify (?:that )?you are (?:a )?human|checking your browser|just a moment\.\.\.|attention required|unusual traffic"
EXPIRED = r"domain (?:name )?(?:has )?expired|this domain is (?:for sale|parked)|buy this domain|domain parking|renew your domain"
GEO = r"not available in your (?:country|region|location)|geo-?blocked|restricted in your (?:country|region)"
SUSPENDED = r"account (?:has been |is )?suspended|this account has been (?:disabled|terminated)|website (?:is )?suspended"
GONE = r"sorry, this page isn'?t available|this content isn'?t available|user not found|page (?:was )?not found|this page doesn.t exist"
PRIVATE = r"this (?:account|profile) is private|follow this account to see|private (?:account|profile|group)"


def classify_outcome(status: int | None, title: str, text: str, forms: list, final_url: str, social: str | None) -> str:
    """'OK', or the reason the page could not be read."""
    low = f"{title}\n{text[:4000]}".lower()
    short = len(text) < 1500
    if status == 451 or (short and re.search(GEO, low)):
        return "Geo-blocked"
    if short and re.search(CAPTCHA, low):
        return "CAPTCHA/bot protection"
    if short and re.search(EXPIRED, low):
        return "Domain expired"
    if short and re.search(SUSPENDED, low):
        return "Account suspended"
    if re.search(PRIVATE, low) and social:
        return "Private profile"
    if status == 401:
        return "Login required"
    if status in (403, 429):
        return "Access denied"
    if status and status >= 400 or (short and social and re.search(GONE, low)):
        return f"Page unavailable (HTTP {status})" if status and status >= 400 else "Page unavailable"
    has_password = any(i["type"] == "password" for f in forms for i in f["inputs"])
    if social and (re.search(r"/(?:accounts/)?login", final_url) or (has_password and short)):
        return "Login required"
    if has_password and len(text) < 350 and re.search(r"members? only|login (?:is )?required|please (?:log|sign) ?in to (?:continue|view)", low):
        return "Login required"
    return "OK"


def _private(host: str) -> bool:
    try:
        infos = [host.strip("[]")] if re.fullmatch(r"[\d.]+|\[?[0-9a-f:]+\]?", host) else [i[4][0] for i in socket.getaddrinfo(host, None)]
        return any(not ipaddress.ip_address(a.split("%")[0]).is_global for a in infos)
    except (OSError, ValueError):
        return False


def sha256_file(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def parse_upi_uri(uri: str) -> dict:
    q = parse_qs(urlsplit(uri).query)
    get = lambda k: unquote(q.get(k, [""])[0]).strip()
    return {"upi": get("pa").lower(), "name": get("pn"), "amount": get("am"), "note": get("tn"), "merchant_code": get("mc")}


class Browser:
    """One isolated browser profile per investigation; it is deleted when the investigation ends."""

    def __init__(self, folder: Path):
        self.folder, self.blocked, self._host_ok = folder, [], {}
        folder.mkdir(parents=True, exist_ok=True)

    def __enter__(self):
        self.pw = sync_playwright().start()
        args = ["--disable-extensions", "--no-first-run"]
        opts = {}
        if settings.DEMO_MODE:
            args.append("--host-resolver-rules=" + demo.resolver_rules())
        proxy = os.environ.get("HTTPS_PROXY")
        if proxy:
            opts["proxy"] = {"server": proxy, "bypass": "*.test,*.example"}
        self.browser = self.pw.chromium.launch(args=args, executable_path=settings.CHROMIUM_PATH, **opts)
        major = self.browser.version.split(".")[0]
        self.ctx = self.browser.new_context(
            viewport={"width": 1280, "height": 900}, locale="en-IN", timezone_id="Asia/Kolkata", accept_downloads=False,
            service_workers="block", permissions=[],
            user_agent=f"Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/{major}.0.0.0 Safari/537.36")
        self.ctx.route("**/*", self._guard)
        return self

    def __exit__(self, *_):
        try:
            self.browser.close()
        finally:
            self.pw.stop()

    def _allowed_host(self, host: str) -> bool:
        if settings.DEMO_MODE and demo.site(host):
            return True
        if host not in self._host_ok:
            self._host_ok[host] = host != "localhost" and not _private(host)
        return self._host_ok[host]

    def _guard(self, route):
        req = route.request
        if req.url.startswith(("data:", "blob:")):
            return route.continue_()
        why = None
        if req.method not in SAFE_METHODS:
            why = f"{req.method} request"
        elif not self._allowed_host(host_of(req.url)):
            why = "private network address"
        if why:
            self.blocked.append({"why": why, "host": host_of(req.url)})
            return route.abort("blockedbyclient")
        route.continue_()

    def visit(self, url: str, name: str) -> dict:
        """Open one page. When an https link has no working HTTPS service, the plain http address is tried once."""
        out = self._open(url, name)
        if url.startswith("https://") and out["http_status"] is None and out["outcome"] == "Page unavailable":
            plain = self._open("http://" + url[8:], name)
            if plain["http_status"]:
                plain["url"] = url
                plain["redirects"].insert(0, {"url": url, "status": "no HTTPS service, opened over http"})
                return plain
        return out

    def _open(self, url: str, name: str) -> dict:
        """Open one address. Always returns a record, including for failures."""
        out = {"url": url, "final_url": None, "accessed_at": db.now(), "http_status": None, "scheme": None, "redirects": [],
               "outcome": "Page unavailable", "title": "", "text": "", "forms": [], "links": [], "frames": [], "scripts": [],
               "images": [], "meta": {}, "headers": {}, "qr": [], "screenshot": None, "html": None}
        page = self.ctx.new_page()
        page.on("popup", lambda p: p.close())
        try:
            resp = page.goto(url, wait_until="domcontentloaded", timeout=25000)
            try:
                page.wait_for_load_state("networkidle", timeout=5000)
            except PWTimeout:
                pass
            if resp:
                chain, r = [], resp.request
                while r:
                    chain.append(r)
                    r = r.redirected_from
                for r in reversed(chain[1:]):
                    rr = r.response()
                    out["redirects"].append({"url": r.url, "status": rr.status if rr else None})
                out["http_status"] = resp.status
                out["headers"] = {k: v[:200] for k, v in resp.headers.items() if k in ("server", "via", "cf-ray", "x-powered-by", "x-amz-cf-id", "x-cache", "x-served-by")}
            out["final_url"] = page.url
            if resp and page.url.split("#")[0] != resp.url.split("#")[0]:  # moved again by script or meta refresh
                out["redirects"].append({"url": resp.url, "status": "script"})
            if any(not self._allowed_host(host_of(u)) for u in [page.url, *(x["url"] for x in out["redirects"])]):
                out["outcome"] = "Blocked by safety rules"
                return out
            out["scheme"] = urlsplit(page.url).scheme.upper()
            data = page.evaluate(PAGE_JS)
            out.update(data, text=data["text"][:MAX_TEXT])
            out["outcome"] = classify_outcome(out["http_status"], out["title"], out["text"], out["forms"], page.url, social_platform(host_of(page.url)))
            self._save(page, name, out)
        except PWTimeout:
            out["outcome"] = "Timeout"
        except PWError as e:
            out["outcome"] = next((label for code, label in NET_ERRORS if code in str(e)), "Page unavailable")
            out["error"] = str(e).splitlines()[0][:200]
        finally:
            page.close()
        return out

    def _save(self, page, name: str, out: dict) -> None:
        shot = self.folder / f"{name}.png"
        size = page.evaluate("() => [document.documentElement.scrollWidth, document.documentElement.scrollHeight]")
        page.screenshot(path=str(shot), full_page=True, clip={"x": 0, "y": 0, "width": min(max(size[0], 1280), 1920), "height": min(max(size[1], 600), 8000)})
        out["screenshot"] = {"path": shot.name, "sha256": sha256_file(shot), "captured_at": db.now()}
        html = self.folder / f"{name}.html"
        html.write_text(page.content(), encoding="utf-8", errors="replace")
        out["html"] = {"path": html.name, "sha256": sha256_file(html)}
        img = Image.open(io.BytesIO(shot.read_bytes())).convert("RGB")
        for i, code in enumerate(zxingcpp.read_barcodes(img)):
            if "QR" not in str(code.format).upper():
                continue
            p = code.position
            xs, ys = [q.x for q in (p.top_left, p.top_right, p.bottom_left, p.bottom_right)], [q.y for q in (p.top_left, p.top_right, p.bottom_left, p.bottom_right)]
            crop = self.folder / f"{name}-qr{i + 1}.png"
            img.crop((max(min(xs) - 25, 0), max(min(ys) - 25, 0), min(max(xs) + 25, img.width), min(max(ys) + 25, img.height))).save(crop)
            out["qr"].append({"data": code.text, "path": crop.name, "sha256": sha256_file(crop),
                              **(parse_upi_uri(code.text) if code.text.lower().startswith("upi:") else {})})


NEXT_WORDS = {"pay": 9, "deposit": 9, "recharge": 9, "checkout": 9, "upi": 9, "apply": 7, "register": 6, "login": 6, "kyc": 8, "verify": 7,
              "invest": 5, "plan": 4, "contact": 5, "support": 4, "about": 3, "withdraw": 6, "claim": 6, "join": 5, "buy": 5}


def next_links(page: dict, visited: set[str], limit: int = 8) -> list[dict]:
    """Same-site links worth opening next, best first. Never leaves the site under investigation."""
    home, best = registered(host_of(page["final_url"] or page["url"])), {}
    for a in page["links"]:
        href = a["href"].split("#")[0]
        if not href.startswith("http") or registered(host_of(href)) != home or href.rstrip("/") in visited:
            continue
        if re.search(r"\.(?:apk|exe|zip|pdf|jpg|png|msi)(?:$|\?)|logout|delete|unsubscribe", href, re.I):
            continue
        words = (a["text"] + " " + urlsplit(href).path).lower()
        score = sum(v for w, v in NEXT_WORDS.items() if w in words)
        if score and score > best.get(href, {}).get("score", 0):
            best[href] = {"url": href, "text": a["text"], "score": score}
    return sorted(best.values(), key=lambda x: -x["score"])[:limit]


def clear_folder(folder: Path) -> None:
    shutil.rmtree(folder, ignore_errors=True)
