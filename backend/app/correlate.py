"""Links between sites: shared servers, name servers, certificates, payment accounts, contacts, redirects and wording."""
import re

from . import db
from .domains import host_of, registered
from .extract import by_pattern

STOP_NS = r"cloudflare|awsdns|googledomains|domaincontrol|azure-dns|registrar-servers|nsone|wixdns|dns-parking"
BAD, SUSPICIOUS = ("Blacklisted", "Previously Actioned"), ("Blacklisted", "Previously Actioned", "Previously Reported", "Under Monitoring")


def facts(domain: str, net: dict, pages: list, pay: dict) -> list[tuple[str, str]]:
    """The identifiers that can tie this site to another one."""
    out = [("ip", a) for a in net["dns"]["A"]] + [("nameserver", n) for n in net["dns"]["NS"] if not re.search(STOP_NS, n)]
    if net["ssl"].get("fingerprint"):
        out.append(("certificate", net["ssl"]["fingerprint"]))
    out += [("upi", u["upi"]) for u in pay["upis"]] + [("bank_account", a) for a in pay["bank_accounts"]] + [("crypto", w) for w in pay["wallets"]]
    for p in pages:
        for h in by_pattern(p["text"]) if p["outcome"] == "OK" else []:
            if h.type in ("phone", "email", "telegram", "whatsapp", "instagram"):
                out.append(("phone" if h.type == "whatsapp" else h.type, h.norm))
        for u in [r["url"] for r in p["redirects"]] + [p["final_url"] or ""]:
            if u and registered(host_of(u)) != domain:
                out.append(("redirect", registered(host_of(u))))
    out += [("payment_domain", x["domain"]) for x in pay["links"]]
    return list(dict.fromkeys(out))


def remember(domain: str, items: list[tuple[str, str]], source: str) -> None:
    with db.tx() as con:
        con.executemany("INSERT OR IGNORE INTO known_infra(kind,value,domain,source,seen_on) VALUES(?,?,?,?,?)",
                        [(k, v, domain, source, db.now()) for k, v in items])


def _standing(domain: str) -> tuple[bool, bool, str]:
    e = db.row("SELECT status FROM domain_intel WHERE domain=?", (domain,))
    st = e["status"] if e else None
    listed = db.row("SELECT 1 x FROM blacklist_entries b JOIN blacklist_sources s ON s.id=b.source_id WHERE s.enabled=1 AND b.value=?", (domain,))
    run = db.row("SELECT r.level, s.verification, s.final_type FROM sites s LEFT JOIN runs r ON r.id=s.current_run WHERE s.domain=? ORDER BY r.score DESC", (domain,))
    benign = bool(st == "Whitelisted" or run and (run["final_type"] or "").startswith("Benign"))
    bad = not benign and (st in BAD or bool(listed))
    return bad, not benign and (bad or st in SUSPICIOUS or bool(run and run["level"] in ("High", "Critical", "Medium"))), st or (run["level"] + " risk" if run and run["level"] else "Seen")


def related(domain: str, items: list[tuple[str, str]], pay_ids: list[tuple[str, str]], key: str = "") -> dict:
    shared, cache = [], {}
    for kind, value in items:
        rows = db.rows("SELECT DISTINCT domain, seen_on FROM known_infra WHERE kind=? AND value=? AND domain<>?", (kind, value, domain))
        if kind in ("redirect", "payment_domain"):
            rows = [{"domain": value, "seen_on": db.now()}]
        for r in rows:
            if r["domain"] not in cache:
                cache[r["domain"]] = _standing(r["domain"])
            bad, sus, st = cache[r["domain"]]
            shared.append({"kind": kind, "value": value, "domain": r["domain"], "seen_on": r["seen_on"], "bad": bad, "suspicious": sus, "standing": st})
    for r in db.rows("SELECT DISTINCT domain, seen_on, kind FROM known_infra WHERE kind IN ('redirect','payment_domain') AND value=? AND domain<>?", (domain, domain)):
        bad, sus, st = cache.setdefault(r["domain"], _standing(r["domain"]))
        shared.append({"kind": r["kind"], "value": domain, "domain": r["domain"], "seen_on": r["seen_on"], "bad": bad, "suspicious": sus, "standing": st})
    own = {x["id"] for x in db.rows("""SELECT DISTINCT s.complaint_id id FROM indicator_sources s JOIN indicators i ON i.id=s.indicator_id
        WHERE (i.type='domain' AND i.norm=?) OR (i.type='url' AND i.norm=?)""", (domain, key))}
    others = []
    for kind, value in pay_ids:
        others += [{"value": value, **x} for x in db.rows("""SELECT DISTINCT c.id, c.complaint_id FROM complaints c JOIN indicator_sources s ON s.complaint_id=c.id
            JOIN indicators i ON i.id=s.indicator_id WHERE i.type=? AND i.norm=?""", (kind, value)) if x["id"] not in own]
    return {"shared": shared, "payee_complaints": others}


def shingles(text: str) -> set[str]:
    w = re.findall(r"\w+", text.lower())
    return {" ".join(w[i:i + 4]) for i in range(len(w) - 3)}


def similar_content(domain: str, text: str) -> list[dict]:
    """Earlier risky sites whose wording overlaps with this one: shared four-word runs, as a share of the shorter site."""
    mine, out = shingles(text), []
    if len(mine) < 15:
        return []
    for r in db.rows("""SELECT s.domain, r.level, s.verification, json_extract(r.data,'$.fingerprint_text') t FROM sites s JOIN runs r ON r.id=s.current_run
            WHERE s.domain<>? AND s.kind='website' AND r.level IN ('Medium','High','Critical') AND COALESCE(s.final_type,'') NOT LIKE 'Benign%'""", (domain,)):
        other = shingles(r["t"] or "")
        if len(other) >= 15:
            out.append({"domain": r["domain"], "similarity": round(len(mine & other) / min(len(mine), len(other)), 3), "level": r["level"]})
    return sorted((x for x in out if x["similarity"] >= 0.2), key=lambda x: -x["similarity"])[:8]


def network() -> dict:
    """Sites and the identifiers they share, for the network view. Only identifiers used by two or more sites are drawn."""
    rows = db.rows("""SELECT k.kind, k.value, k.domain FROM known_infra k JOIN
        (SELECT kind, value FROM known_infra GROUP BY kind, value HAVING COUNT(DISTINCT domain) > 1) g ON g.kind=k.kind AND g.value=k.value
        WHERE k.kind NOT IN ('redirect','payment_domain')""")
    rows += db.rows("SELECT kind, value, domain FROM known_infra WHERE kind IN ('redirect','payment_domain')")
    nodes, links, parent = {}, [], {}

    def find(x):
        while parent.setdefault(x, x) != x:
            x = parent[x]
        return x
    for r in rows:
        d = "d:" + r["domain"]
        direct = r["kind"] in ("redirect", "payment_domain")
        o = "d:" + r["value"] if direct else f"{r['kind']}:{r['value']}"
        for i, label, kind in ((d, r["domain"], "domain"), (o, r["value"], "domain" if direct else r["kind"])):
            if i not in nodes:
                s = db.row("SELECT s.id, r.level, r.score FROM sites s LEFT JOIN runs r ON r.id=s.current_run WHERE s.domain=? ORDER BY r.score DESC", (label,)) if kind == "domain" else None
                nodes[i] = {"id": i, "label": label, "kind": kind, "site_id": s and s["id"], "level": s and s["level"]}
        links.append({"source": d, "target": o, "kind": r["kind"]})
        parent[find(d)] = find(o)
    groups = {}
    for i in nodes:
        groups.setdefault(find(i), []).append(i)
    clusters = sorted(({"nodes": [nodes[i] for i in g], "links": [l for l in links if l["source"] in set(g)],
                        "domains": sum(nodes[i]["kind"] == "domain" for i in g)} for g in groups.values()), key=lambda c: -c["domains"])
    return {"clusters": [c for c in clusters if c["domains"] > 1]}
