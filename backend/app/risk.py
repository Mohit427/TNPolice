"""Red-flag rules and scoring. Every flag carries a plain reason and the evidence behind it.

Two numbers are shown because they answer different questions:
  red-flag percentage = weight of flags raised / weight of all checks that could be made
  weighted risk score = 100 * (1 - product of (1 - weight/100)) over the flags raised
The second drives the risk level: one strong sign counts more than several weak ones, extra flags always raise it, and it
never passes 100. The AI has no part in either number.
"""
import re
from dataclasses import dataclass, field

from rapidfuzz.distance import JaroWinkler

from . import configdata, db, intel
from .domains import host_of, registered, split_host

NA = None  # the check could not be made, so it does not count for or against the site
CONTENT, PAYMENT = "Website content", "Payment"

SENSITIVE = r"\b(?:otp|cvv|pin|aadhaa?r|pan(?: ?card)?|password|card.?(?:no|num|number)|net.?banking|expiry|mpin)\b|card_number|\bpwd\b"
FREE_MAIL = r"[\w.+-]+@(?:gmail|yahoo|outlook|hotmail|rediffmail|protonmail|proton)\.\w+"
GENERIC = {"private", "limited", "ltd", "pvt", "india", "official", "website", "the", "and", "home", "online", "company", "com", "store", "shop"}


@dataclass
class Case:
    """Everything known about one site when it is scored."""
    url: str
    domain: str
    kind: str
    pages: list
    net: dict
    pay: dict
    lookalikes: list
    blacklist: dict
    status: dict
    related: dict
    similar: list
    history: dict = field(default_factory=dict)
    is_white: bool = False

    @property
    def ok(self):
        return [p for p in self.pages if p["outcome"] == "OK"]

    @property
    def text(self):
        return "\n".join(f"{p['title']}\n{p['text']}" for p in self.ok)

    @property
    def inputs(self):
        return [i for p in self.ok for f in p["forms"] for i in f["inputs"]]


def _quote(text: str, m: re.Match) -> str:
    a, b = max(0, m.start() - 40), min(len(text), m.end() + 40)
    while a > 0 and not text[a - 1].isspace():  # keep whole words at both ends
        a -= 1
    while b < len(text) and not text[b].isspace():
        b += 1
    return re.sub(r"\s+", " ", text[a:b]).strip()


def _brand_words(c: Case) -> set[str]:
    """Words the site uses for its own name, from the title and domain."""
    title = re.split(r"[|\-–:]", c.ok[0]["title"])[0] if c.ok else ""
    words = set(re.findall(r"[a-z]{3,}", (title + " " + re.sub(r"[-\d]", " ", split_host(c.domain)[0])).lower()))
    return words - GENERIC


def _payee_fits(c: Case, *names) -> bool:
    words = _brand_words(c)
    blob = re.sub(r"[^a-z]", "", " ".join(names).lower())
    return any(w in blob for w in words if len(w) >= 4) or any(JaroWinkler.similarity(w, blob) > 0.9 for w in words)


def claimed_brand(c: Case) -> dict | None:
    """A known organisation this site presents itself as, although the domain is not theirs."""
    # Titles and page headers only: a shop that merely accepts PhonePe is not posing as PhonePe
    head = " ".join(p["title"] + " " + p["text"][:120] for p in c.ok).lower()
    head = re.sub(r"\S*@\S*|(?:pay|paid|accept|via|using|with|through)\w*\s+(?:by|with|using|via)?\s*\w+", " ", head)
    for b in configdata.brands()["brands"]:
        if intel.in_domain_list(host_of(c.url), b["domains"]):
            return None
        if re.search(rf"\b{re.escape(b['name'].lower())}\b", head):
            return b
    return None


def _government(c: Case):
    m = next((m for p in configdata.brands()["government_phrases"] if (m := re.search(re.escape(p), c.text, re.I))), None)
    return m if m and not intel.in_domain_list(c.domain, configdata.brands()["government_domains"]) else None


# Each check returns NA (not applicable), False (checked, fine) or (reason, evidence)

def recent_domain(c, p):
    a = c.net.get("age_days")
    if a is None:
        return NA
    return a <= p.get("days", 180) and (f"The domain was registered {a} days ago.", f"Created {c.net['registration']['created']}")


def registration_hidden(c, p):
    r = c.net["registration"]
    if not r["source"]:
        return "The registry returned no registration details.", c.domain
    if not r["created"] and not r["registrar"]:
        return "No registrar or creation date is published.", c.domain
    if re.search(r"privacy|redacted|proxy|withheld", r["registrant"] or "", re.I):
        return "The owner is hidden behind a privacy service.", r["registrant"]
    return False


def malicious_host(c, p):
    if not c.net.get("hosting"):
        return NA
    bad = [r for r in c.related["shared"] if r["kind"] == "ip" and r["bad"]]
    return bool(bad) and (f"The server address {c.net['hosting']['ip']} also hosts a domain already blacklisted or actioned.",
                          ", ".join(sorted({r["domain"] for r in bad})))


def shared_infra(c, p):
    if not (c.net.get("hosting") or c.net["dns"]["NS"]):
        return NA
    doms = sorted({r["domain"] for r in c.related["shared"] if r["kind"] in ("ip", "certificate") and r["suspicious"]})
    return len(doms) >= 2 and (f"{len(doms)} other suspicious domains in our records use the same server or certificate.", ", ".join(doms[:6]))


def lookalike(c, p):
    x = c.lookalikes
    return bool(x) and ("; ".join(f"{i['how']} of {i['match']}" for i in x[:3]) + ".", ", ".join(i["domain"] for i in x[:3]))


def blacklist_match(c, p):
    if c.blacklist["status"] == "Unknown" and not (c.status["entry"] or {}).get("status") == "Blacklisted":
        return NA
    m = c.blacklist["matches"]
    if m:
        return f"Listed as {m[0]['status']} by {m[0]['source']} (reliability {m[0]['reliability']}%).", m[0]["reason"] or m[0]["value"]
    if (c.status["entry"] or {}).get("status") == "Blacklisted":
        return "Marked as blacklisted in the internal domain register.", c.status["entry"]["notes"] or c.domain
    return False


def weak_ssl(c, p):
    s = c.net["ssl"]
    if not c.ok:
        return NA
    if s["valid"] is False:
        return "The HTTPS certificate does not pass validation.", s["error"]
    if not s["present"]:
        return "The site has no HTTPS, so anything typed into it can be read in transit.", s["error"]
    return False


def infra_changes(c, p):
    if c.history.get("runs", 0) < 2:
        return NA
    n = c.history["infra_changes"]
    return bool(n) and (f"The server address or DNS changed {n} time(s) since we first checked.", "; ".join(c.history["infra_notes"][:3]))


def free_host(c, p):
    h = host_of(c.url)
    f = intel.search_free_host(h)
    if f:
        return "The site sits on a free website builder, which hides who runs it.", f
    return bool(re.fullmatch(r"[\d.]+", h)) and ("The link uses a raw IP address in place of a name.", h)


def fake_identity(c, p):
    b, g = claimed_brand(c), _government(c)
    if b:
        return f"The page presents itself as {b['name']}, but the domain does not belong to it.", f"Genuine domain: {b['domains'][0]}"
    return bool(g) and ("The page claims to be a government service, but it is not on a government domain.", _quote(c.text, g))


def sensitive_info(c, p):
    got = [i["label"] or i["name"] for i in c.inputs if re.search(SENSITIVE, f"{i['label']} {i['name']}", re.I)]
    return bool(got) and (f"A form asks for {len(got)} sensitive detail(s).", ", ".join(got[:6]))


def fake_support(c, p):
    m = re.search(FREE_MAIL, c.text, re.I)
    if m:
        return "The official contact is a free email account.", m.group()
    m = re.search(r"(?:care|support|helpline|help ?desk|toll.?free)[^.\n]{0,25}?((?:\+91[\s-]?)?[6-9]\d{4}\s?\d{5})", c.text, re.I)
    return bool(m) and ("The support line is a personal mobile number.", m.group(1))


def credential_page(c, p):
    got = [i for i in c.inputs if i["type"] == "password" or re.search(r"\botp\b|\bcvv\b|\bm?pin\b", f"{i['label']} {i['name']}", re.I)]
    return bool(got) and ("The page collects login or card credentials on a site we have not verified.", ", ".join(i["label"] or i["name"] or "password" for i in got[:5]))


def brand_mismatch(c, p):
    b = claimed_brand(c)
    if b:
        return f"The branding says {b['name']}, but the domain is {c.domain}.", c.ok[0]["title"]
    title = re.split(r"[|\-–:]", c.ok[0]["title"])[0].strip()
    label = re.sub(r"[^a-z]", "", split_host(c.domain)[0])
    words = [w for w in re.findall(r"[a-z]{4,}", title.lower()) if w not in GENERIC]
    if not words or len(title) > 40:
        return NA
    return not any(w in label for w in words) and JaroWinkler.similarity("".join(words), label) < 0.8 and \
        ("The name on the page has nothing in common with the domain.", f"{title} on {c.domain}")


def cross_redirect(c, p):
    start, end = registered(host_of(c.url)), registered(host_of(c.ok[0]["final_url"]))
    return start != end and (f"The link {start} forwards visitors to {end}.", c.ok[0]["final_url"])


def new_high_risk(c, p):
    a = c.net.get("age_days")
    if a is None:
        return NA
    risky = c.pay["asks_payment"] or sensitive_info(c, {}) or fake_identity(c, {})
    return bool(a <= p.get("days", 180) and risky) and ("A new site is already asking for money or personal details.", f"{a} days old")


def content_match(c, p):
    m = [s for s in c.similar if s["similarity"] >= p.get("similarity", 0.6)]
    return bool(m) and (f"{round(m[0]['similarity'] * 100)}% of the wording matches {m[0]['domain']}, seen in an earlier case.", ", ".join(s["domain"] for s in m[:4]))


def anon_transfer(c, p):
    if c.pay["wallets"]:
        return "Money goes to a crypto wallet that names no owner.", c.pay["wallets"][0]
    if "Gift cards/vouchers" in c.pay["modes"]:
        return "Payment by gift card code leaves no named recipient.", "Gift card or voucher"
    nameless = [u["upi"] for u in c.pay["upis"] if not u["name"]]
    return bool(nameless and not c.pay["gateways"]) and ("The page gives a UPI ID without naming who receives the money.", ", ".join(nameless[:4]))


def personal_account(c, p):
    who = [u for u in c.pay["upis"] if not _payee_fits(c, u["upi"], u["name"]) and re.search(r"^[a-z]+[._][a-z]+\d*@|^[a-z]{3,}\d{2,}@|^[6-9]\d{9}@", u["upi"])]
    if who:
        return "Buyers are told to pay an individual's UPI ID, not a business account.", ", ".join(f"{u['upi']} ({u['name']})" if u["name"] else u["upi"] for u in who[:3])
    if c.pay["bank_accounts"] and c.pay["beneficiaries"] and not _payee_fits(c, *c.pay["beneficiaries"]):
        return "Buyers are told to transfer to a bank account in a person's name.", c.pay["beneficiaries"][0]
    return False if c.pay["upis"] or c.pay["beneficiaries"] else NA


def third_party_account(c, p):
    names = c.pay["beneficiaries"]
    if not names:
        return NA
    bad = [n for n in names if not _payee_fits(c, n)]
    return bool(bad) and ("The named recipient has no visible link to the business.", ", ".join(bad[:3]))


def upi_mismatch(c, p):
    if not c.pay["upis"]:
        return NA
    bad = [u["upi"] for u in c.pay["upis"] if not _payee_fits(c, u["upi"], u["name"])]
    return bool(bad) and ("The UPI ID does not contain the name the site trades under.", ", ".join(bad[:4]))


def multiple_payees(c, p):
    ids = [u["upi"] for u in c.pay["upis"]] + c.pay["bank_accounts"] + c.pay["wallets"]
    if not ids:
        return NA
    return len(ids) > 1 and (f"The site lists {len(ids)} different accounts to pay into.", ", ".join(ids[:5]))


def _pay_domains(c):
    return [x for x in c.pay["links"] if not intel.whitelisted(x["domain"])]


def unknown_pay_link(c, p):
    if not c.pay["links"]:
        return NA
    bad = _pay_domains(c)
    return bool(bad) and (f"The payment button leads to {bad[0]['domain']}, which is not a known payment company.", bad[0]["url"])


def unknown_gateway(c, p):
    if not (c.pay["card_form"] or c.pay["links"] or c.pay["gateways"]):
        return NA
    if c.pay["card_form"] and not c.pay["gateways"]:
        return "Card details are collected directly on the page, without a recognised payment gateway.", c.domain
    bad = [x for x in _pay_domains(c) if re.search(r"pay|gateway|checkout|gw", x["domain"])]
    return bool(bad and not c.pay["gateways"]) and ("The checkout is styled as a payment gateway, but it is not a recognised one.", bad[0]["domain"])


def unauthorised_gateway(c, p):
    if not c.pay["gateways"]:
        return NA
    odd = c.blacklist["matches"] or claimed_brand(c) or _government(c)
    return bool(odd) and ("A recognised gateway is used by a site with a false identity or blacklist record. Ask the gateway to verify the merchant.",
                          ", ".join(g["name"] for g in c.pay["gateways"]))


def gateway_mismatch(c, p):
    forms = [f for pg in c.ok for f in pg["forms"] if f["action"].startswith("http") and any(re.search(r"card|cvv|upi", i["name"] + i["label"], re.I) for i in f["inputs"])]
    if not forms:
        return NA
    bad = [f["action"] for f in forms if registered(host_of(f["action"])) != registered(host_of(c.ok[0]["final_url"]))
           and not any(intel.in_domain_list(host_of(f["action"]), g["domains"]) for g in configdata.brands()["gateways"])]
    return bool(bad) and ("The payment form sends data to a different, unrecognised domain.", bad[0])


def hosted_elsewhere(c, p):
    if not c.pay["links"]:
        return NA
    for x in _pay_domains(c):
        known = db.row("SELECT status FROM domain_intel WHERE domain=? AND status IN ('Blacklisted','Previously Actioned','Previously Reported')", (x["domain"],))
        if known or intel.blacklist(x["url"], x["domain"])["matches"] or any(s["domain"] == x["domain"] and s["suspicious"] for s in c.related["shared"]):
            return "Payment happens on another domain that already has a record with us.", x["domain"]
    return False


def crypto_only(c, p):
    if not c.pay["asks_payment"]:
        return NA
    modes = set(c.pay["modes"]) - {"Cryptocurrency/virtual assets", "Payment links", "Wallets"}
    return bool("Cryptocurrency/virtual assets" in c.pay["modes"] and not modes) and ("Cryptocurrency is the only way to pay, so money is hard to trace or recover.", (c.pay["wallets"] or ["crypto"])[0])


def gift_card(c, p):
    m = re.search(r"[^.\n]{0,50}\b(?:gift ?cards?|google play (?:card|code)|redeem code)\b[^.\n]{0,50}", c.text, re.I)
    asked = m and re.search(r"pay|fee|send|buy a|code", m.group(), re.I)
    return bool(asked) and ("The site asks to be paid with gift card codes.", m.group().strip())


def qr_unidentified(c, p):
    q = [x for x in c.pay["qr"] if x.get("upi")]
    if not q:
        return NA
    bad = [x for x in q if not x["name"]]
    return bool(bad) and ("The payment QR code does not name a beneficiary.", bad[0]["upi"])


def mode_inconsistent(c, p):
    g, b = _government(c), claimed_brand(c)
    if not c.pay["asks_payment"]:
        return NA
    if (g or b) and (c.pay["upis"] or c.pay["wallets"] or c.pay["bank_accounts"]):
        return "A government body or bank would not collect money through this kind of account.", ", ".join(c.pay["modes"])
    if re.search(r"\bloan\b", c.text, re.I) and re.search(r"processing fee|advance|release (?:your )?(?:loan )?amount", c.text, re.I):
        return "A genuine lender deducts its fee from the loan. This site wants it first.", "Fee requested before the loan"
    if re.search(r"\bjob\b|\bvacancy\b|\bhiring\b|\bsalary\b", c.text, re.I):
        return "An employer does not charge applicants to start work.", ", ".join(c.pay["modes"])
    return False


def payee_changes(c, p):
    if c.history.get("runs", 0) < 2:
        return NA
    n = c.history["payee_changes"]
    return bool(n) and (f"The payment identifiers changed {n} time(s) since we first checked.", "; ".join(c.history["payee_notes"][:3]))


def embedded_details(c, p):
    if not (c.pay["upis"] or c.pay["bank_accounts"] or c.pay["wallets"]):
        return NA
    return not c.pay["gateways"] and ("Payment details are written on the page or shown as an image, with no payment gateway.", ", ".join(c.pay["modes"]))


def prior_complaints(c, p):
    n = c.status["complaints"]
    return len(n) > 1 and (f"{len(n)} NCRP complaints name this domain.", ", ".join(x["complaint_id"] for x in n[:6]))


def prior_reports(c, p):
    e = c.status["entry"]
    return bool(e and e["status"] in ("Previously Reported", "Under Monitoring")) and (f"The domain register already lists it as {e['status']}.", e["notes"] or e["reference"] or c.domain)


def prior_action(c, p):
    return "Previously Actioned" in c.status["all"] and ("A blocking or takedown action was taken before, and the site is active or was reported again.", (c.status["entry"] or {}).get("action_taken") or c.domain)


def linked_blacklisted(c, p):
    bad = [r for r in c.related["shared"] if r["kind"] in ("upi", "bank_account", "crypto", "phone", "email", "telegram") and r["bad"]]
    return bool(bad) and (f"It shares a {bad[0]['kind'].replace('_', ' ')} with {bad[0]['domain']}, which is blacklisted or actioned.", bad[0]["value"])


def repeated_payee(c, p):
    if not (c.pay["upis"] or c.pay["bank_accounts"] or c.pay["wallets"]):
        return NA
    hit = [r for r in c.related["shared"] if r["kind"] in ("upi", "bank_account", "crypto")]
    cases = c.related["payee_complaints"]
    if hit:
        return f"The same payment identifier is used by {len({r['domain'] for r in hit})} other site(s).", f"{hit[0]['value']} on " + ", ".join(sorted({r["domain"] for r in hit})[:4])
    return bool(cases) and ("The payment identifier appears in complaints about other cases.", f"{cases[0]['value']} in {cases[0]['complaint_id']}")


CHECKS = {k: v for k, v in list(globals().items()) if callable(v) and getattr(v, "__code__", None) and v.__code__.co_varnames[:2] == ("c", "p")}


def _pattern(c: Case, r: dict, complaint_text: str):
    text = {"page": c.text, "url": c.url, "complaint": complaint_text}.get(r["target"] or "page", c.text)
    if not text:
        return NA
    hits = []
    for rx in r["patterns"]:
        try:
            m = re.search(rx, text, re.I)
        except re.error:
            continue
        if m:
            hits.append(_quote(text, m))
    return bool(hits) and (f"The {r['target'] or 'page'} contains {len(hits)} known warning phrase(s).", " … ".join(hits[:3]))


def combine(weights) -> float:
    left = 1.0
    for w in weights:
        left *= 1 - min(max(w, 0), 100) / 100
    return round((1 - left) * 100, 1)


def level(score: float) -> str:
    t = configdata.thresholds()
    return "Critical" if score >= t["critical"] else "High" if score >= t["high"] else "Medium" if score >= t["medium"] else "Low"


def summarise(flags: list[dict], applicable: list[dict], unread: bool = False) -> dict:
    """unread: no page could be opened, so a low score means missing evidence, not a safe site."""
    def part(sel):
        f, a = [x for x in flags if sel(x)], [x for x in applicable if sel(x)]
        total = sum(x["weight"] for x in a)
        return {"flags": len(f), "applicable": len(a), "score": combine(x["weight"] for x in f),
                "percentage": round(100 * sum(x["weight"] for x in f) / total, 1) if total else 0.0}
    allp, pay = part(lambda x: True), part(lambda x: x["grp"] == PAYMENT)
    overall = level(allp["score"])
    return {**allp, "level": "Unclear" if unread and overall == "Low" else overall, "payment": {**pay, "level": level(pay["score"])},
            "groups": {g: part(lambda x, g=g: x["grp"] == g) for g in dict.fromkeys(x["grp"] for x in applicable)}}


def assess(c: Case, complaint_text: str = "") -> dict:
    """Run every enabled rule. Whitelisted sites and social platforms are not judged on rules meant for unknown websites."""
    flags, applicable, skipped = [], [], []
    for r in configdata.rules():
        result = NA
        if c.is_white:
            pass
        elif c.kind == "profile" and r["grp"] != "Intelligence correlation" and r["kind"] != "pattern":
            pass
        elif r["grp"] in (CONTENT, PAYMENT) and not c.ok and r["target"] not in ("url", "complaint"):
            pass
        elif r["kind"] == "pattern":
            result = _pattern(c, r, complaint_text)
        elif r["id"] in CHECKS:
            result = CHECKS[r["id"]](c, r["params"])
        if result is NA:
            skipped.append(r["id"])
            continue
        item = {"rule_id": r["id"], "grp": r["grp"], "name": r["name"], "weight": r["weight"]}
        applicable.append(item)
        if result:
            flags.append({**item, "reason": result[0], "evidence": str(result[1] or "")[:400]})
    return {**summarise(flags, applicable, unread=not c.ok and not c.is_white), "items": flags, "applicable_rules": applicable, "not_checked": skipped}
