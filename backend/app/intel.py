"""Compares a domain with local intelligence: past complaints, watch lists, blacklists and known names."""
import csv
import io
import re
from pathlib import Path

import httpx
from rapidfuzz.distance import DamerauLevenshtein

from . import db, settings
from .configdata import brands
from .domains import RESERVED_TLDS, host_of, is_domain, is_ip, split_host

HOMOGLYPHS = [("rn", "m"), ("vv", "w"), ("0", "o"), ("1", "l"), ("3", "e"), ("4", "a"), ("5", "s"), ("7", "t"), ("8", "b"), ("$", "s")]
CONFUSABLE = str.maketrans("аеорсухіӏԁɡ", "aeopcyxildg")  # Cyrillic and similar letters that look Latin
BAIT = r"kyc|login|verify|update|support|care|help|refund|bank|secure|online|official|pay|reward|offer|india|app|net|loan|bill|customer"


def in_domain_list(host: str, domains) -> str | None:
    return next((d for d in domains if host == d or host.endswith("." + d)), None)


def whitelisted(host: str) -> bool:
    parts = host.split(".")
    names = [".".join(parts[i:]) for i in range(len(parts) - 1)]
    if not names:
        return False
    marks = ",".join("?" * len(names))
    # An explicit entry for the exact site beats a whitelisted parent, such as a bad page on a shared platform
    entry = {r["domain"]: r["status"] for r in db.rows(f"SELECT domain,status FROM domain_intel WHERE domain IN ({marks})", names)}
    hit = next((entry[n] for n in names if n in entry), None)
    return hit == "Whitelisted"


def skeleton(label: str) -> str:
    """Reduce look-alike characters to one form, so paytrn and payt0m both land near paytm."""
    if label.startswith("xn--"):
        try:
            label = label.encode().decode("idna")
        except UnicodeError:
            pass
    label = label.lower().translate(CONFUSABLE)
    for a, b in HOMOGLYPHS:
        label = label.replace(a, b)
    return label.replace("-", "")


def lookalikes(domain: str) -> list[dict]:
    """Known names this domain resembles, with how it resembles them."""
    label, suffix = split_host(domain)
    if not label:
        return []
    skel, out = skeleton(label), []

    def compare(other: str, name: str, kind: str):
        olabel, osuffix = split_host(other)
        if not olabel or other == domain or len(olabel) < 4:
            return None
        if olabel == label and osuffix != suffix:
            return "TLD variation"
        if label.replace("-", "") == olabel.replace("-", ""):
            return "Hyphen variation"
        oskel = skeleton(olabel)
        if skel == oskel:
            return "Look-alike characters"
        limit = 0 if len(oskel) < 5 else 1 if len(oskel) < 9 else 2
        if limit and DamerauLevenshtein.distance(skel, oskel, score_cutoff=limit) <= limit:
            return "Typographical variation"
        return None

    own = in_domain_list(domain, [d for b in brands()["brands"] for d in b["domains"]])
    if own:
        return []
    for b in brands()["brands"]:
        how = next(filter(None, (compare(d, b["name"], "brand") for d in b["domains"])), None)
        if not how:
            for t in b["tokens"]:
                pieces = re.split(r"[-\d]+", label)
                if t in pieces or (len(t) >= 5 and t in skel) or (len(t) >= 3 and re.fullmatch(rf"(?:{BAIT})*{t}(?:{BAIT})+|(?:{BAIT})+{t}", skel)):
                    how = "Contains the name"
                    break
        if how:
            out.append({"match": b["name"], "domain": b["domains"][0], "how": how, "kind": "brand"})
    known = db.rows("SELECT domain, status FROM domain_intel WHERE status<>'Whitelisted' AND domain<>?", (domain,))
    known += db.rows("SELECT DISTINCT domain, 'Seen before' status FROM sites WHERE domain<>? AND kind='website'", (domain,))
    seen = set()
    for k in known:
        if k["domain"] in seen:
            continue
        how = compare(k["domain"], k["domain"], "case")
        if how:
            seen.add(k["domain"])
            out.append({"match": k["domain"], "domain": k["domain"], "how": how, "kind": "case", "status": k["status"]})
    return out


def blacklist(url: str, domain: str) -> dict:
    """Confirmed Blacklisted / Reported / Suspected / Not Found / Unknown, with every matching source."""
    sources = db.rows("SELECT * FROM blacklist_sources WHERE enabled=1")
    if not any(s["entries"] or s["last_sync"] for s in sources):
        return {"status": "Unknown", "yes_no": "Unknown", "matches": [], "checked": [], "related": []}
    host = host_of(url)
    keys = {domain, host, host.removeprefix("www."), url.split("://", 1)[-1].rstrip("/")}
    marks = ",".join("?" * len(keys))
    m = db.rows(f"""SELECT e.value,e.status,e.reason,e.category,e.listed_at,s.name source,s.reliability,s.last_sync
        FROM blacklist_entries e JOIN blacklist_sources s ON s.id=e.source_id WHERE s.enabled=1 AND e.value IN ({marks})
        ORDER BY s.reliability DESC""", tuple(keys))
    order = ["Confirmed Blacklisted", "Reported", "Suspected"]
    status = min((x["status"] for x in m if x["status"] in order), key=order.index, default="Not Found")
    label = split_host(domain)[0]
    related = db.rows("""SELECT DISTINCT e.value, e.status FROM blacklist_entries e JOIN blacklist_sources s ON s.id=e.source_id
        WHERE s.enabled=1 AND e.value LIKE ? AND e.value NOT IN (%s) LIMIT 10""" % marks, (f"{label}.%", *keys)) if len(label) > 3 else []
    return {"status": status, "yes_no": "Yes" if m else "No", "matches": m, "related": related,
            "checked": [s["name"] for s in sources]}


def complaints_for(domain: str, key: str | None = None) -> list[dict]:
    return db.rows("""SELECT DISTINCT c.id, c.complaint_id, c.reported_on, c.category, c.amount, c.district FROM complaints c
        JOIN indicator_sources s ON s.complaint_id=c.id JOIN indicators i ON i.id=s.indicator_id
        WHERE (i.type='domain' AND i.norm=?) OR (i.type IN ('url','social_url') AND i.norm=?) ORDER BY c.reported_on""", (domain, key or ""))


def domain_status(url: str, domain: str, bl: dict, site_id: int | None = None) -> dict:
    """One headline status, plus every status that applies."""
    entry = db.row("SELECT * FROM domain_intel WHERE domain=?", (domain,))
    seen = complaints_for(domain)
    all_ = []
    if whitelisted(host_of(url)):
        all_.append("Whitelisted or Benign")
    if entry and entry["status"] == "Previously Actioned" or db.row(
            "SELECT 1 x FROM notices n JOIN sites s ON s.id=n.site_id WHERE s.domain=? AND s.id<>?", (domain, site_id or 0)):
        all_.append("Previously Actioned")
    if entry and entry["status"] == "Blacklisted" or bl["status"] in ("Confirmed Blacklisted", "Reported"):
        all_.append("Blacklisted")
    if entry and entry["status"] == "Under Monitoring" or db.row("SELECT 1 x FROM sites WHERE domain=? AND monitored=1", (domain,)):
        all_.append("Under Monitoring")
    if entry and entry["status"] == "Previously Reported" or len(seen) > 1:
        all_.append("Previously Reported")
    return {"status": all_[0] if all_ else "New", "all": all_ or ["New"], "entry": entry, "complaints": seen}


def _clean_value(v: str) -> str | None:
    v = v.strip().lower()
    if not v or v.startswith("#"):
        return None
    if "/" not in v:
        return v if is_domain(v) or is_ip(v) else None
    bare = v.split("://", 1)[-1].rstrip("/")
    host = host_of(v)
    # a feed lists a bad page; the whole domain is only bad when the link is the site's front page
    return host.removeprefix("www.") if "/" not in bare else bare


def load_source(sid: int, text: str) -> int:
    """Replace a source's entries from CSV (value,status,category,reason,listed_at) or a plain list."""
    src = db.row("SELECT * FROM blacklist_sources WHERE id=?", (sid,))
    lines = text.lstrip("\ufeff").splitlines()
    table = []
    if lines and "," in lines[0] and re.search(r"value|domain|url", lines[0], re.I):
        for r in csv.DictReader(io.StringIO("\n".join(lines))):
            r = {(k or "").strip().lower(): (v or "").strip() if isinstance(v, str) else "" for k, v in r.items()}
            v = _clean_value(r.get("value") or r.get("domain") or r.get("url") or "")
            if v:
                table.append((sid, v, r.get("status") or src["default_status"], r.get("reason"), r.get("category"), r.get("listed_at") or db.now()))
    else:
        table = [(sid, v, src["default_status"], None, None, db.now()) for v in map(_clean_value, lines) if v]
    with db.tx() as con:
        con.execute("DELETE FROM blacklist_entries WHERE source_id=?", (sid,))
        con.executemany("INSERT OR IGNORE INTO blacklist_entries(source_id,value,status,reason,category,listed_at) VALUES(?,?,?,?,?,?)", table)
        n = con.execute("SELECT COUNT(*) n FROM blacklist_entries WHERE source_id=?", (sid,)).fetchone()["n"]
        con.execute("UPDATE blacklist_sources SET entries=?, last_sync=? WHERE id=?", (n, db.now(), sid))
    return n


def sync_source(sid: int) -> int:
    s = db.row("SELECT * FROM blacklist_sources WHERE id=?", (sid,))
    if s["kind"] == "url":
        r = httpx.get(s["location"], timeout=40, follow_redirects=True)
        r.raise_for_status()
        return load_source(sid, r.text)
    p = Path(s["location"])
    return load_source(sid, (p if p.is_absolute() else settings.CONFIG_DIR / p).read_text(encoding="utf-8-sig"))


def set_domain(domain: str, status: str, **kw) -> None:
    cols = {"category": None, "source": None, "reference": None, "notes": None, "action_taken": None, "action_date": None, **kw}
    names = list(cols)
    db.execute(f"INSERT INTO domain_intel(domain,status,updated_at,{','.join(names)}) VALUES(?,?,?,{','.join('?' * len(names))}) "
               f"ON CONFLICT(domain) DO UPDATE SET status=excluded.status, updated_at=excluded.updated_at, "
               + ", ".join(f"{n}=COALESCE(excluded.{n},{n})" for n in names), (domain, status, db.now(), *cols.values()))


def search_free_host(host: str) -> str | None:
    return in_domain_list(host, brands()["free_hosts"]) if host.rsplit(".", 1)[-1] not in RESERVED_TLDS else None


