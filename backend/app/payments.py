"""Reads how a website asks to be paid. Looks only at what the page shows; it never opens a payment."""
import re

from .capture import parse_upi_uri
from .configdata import brands
from .domains import host_of, registered
from .extract import by_pattern
from .intel import in_domain_list

MODES = [
    ("UPI", r"\bupi\b|g(?:oogle )?pay\b|phonepe|\bbhim\b|upi://"),
    ("IMPS/NEFT/RTGS", r"\b(?:imps|neft|rtgs)\b"),
    ("Debit/Credit Card", r"\b(?:debit|credit)\s*(?:/|or|and|&)?\s*(?:credit\s*)?cards?\b|\bvisa\b|mastercard|\brupay\b|card number"),
    ("Net Banking", r"\bnet\s?banking\b"),
    ("Wallets", r"\bwallets?\b(?! address)|paytm wallet|amazon pay|mobikwik"),
    ("Cryptocurrency/virtual assets", r"\busdt\b|\bbitcoin\b|\bbtc\b|\bethereum\b|\bcrypto(?:currency)?\b|trc-?20|erc-?20"),
    ("Gift cards/vouchers", r"\bgift\s?cards?\b|\bgoogle play (?:card|code)|\bredeem code|\bvouchers? code"),
    ("International payment", r"\bpaypal\b|\bwestern union\b|\bmoneygram\b|\bswift code\b|\bwire transfer\b"),
    ("Cash on delivery", r"cash on delivery|\bcod\b"),
]
PAY_TEXT = re.compile(r"\bpay(?:ment)?\b|\bdeposit\b|\bcheckout\b|\brecharge\b|\bbuy now\b|\badd money\b", re.I)
NAMED = re.compile(r"(?:account (?:holder|name)|a/c name|beneficiary(?: name)?|payee(?: name)?|name)\s*[:\-]\s*([A-Z][A-Za-z .&]{2,50})")


def analyse(pages: list[dict]) -> dict:
    ok = [p for p in pages if p["outcome"] == "OK"]
    home = registered(host_of(ok[0]["final_url"])) if ok else ""
    text = "\n".join(p["text"] for p in ok)
    blob = text + "\n" + "\n".join(i["label"] + " " + i["name"] for p in ok for f in p["forms"] for i in f["inputs"])
    modes = [m for m, rx in MODES if re.search(rx, blob, re.I)]
    upis, accounts, wallets, ifsc, gateways, links, qr = {}, [], [], [], {}, [], []

    def upi(value, name="", via="text", url=""):
        if value:
            e = upis.setdefault(value, {"upi": value, "name": "", "via": [], "url": url})
            e["name"] = e["name"] or name
            if via not in e["via"]:
                e["via"].append(via)

    for p in ok:
        for h in by_pattern(p["text"]):
            if h.type == "upi":
                upi(h.norm, via="text", url=p["final_url"])
            elif h.type == "bank_account" and h.norm not in accounts:
                accounts.append(h.norm)
            elif h.type == "ifsc" and h.norm not in ifsc:
                ifsc.append(h.norm)
            elif h.type == "crypto" and h.norm not in wallets:
                wallets.append(h.norm)
        for q in p["qr"]:
            qr.append({k: q.get(k) for k in ("data", "path", "sha256", "upi", "name", "amount")} | {"page": p["final_url"]})
            if q.get("upi"):
                upi(q["upi"], q["name"], "QR code", p["final_url"])
        for a in p["links"]:
            if a["href"].lower().startswith("upi:"):
                u = parse_upi_uri(a["href"])
                upi(u["upi"], u["name"], "payment link", p["final_url"])
        targets = [(u, "script") for u in p["scripts"]] + [(u, "frame") for u in p["frames"]] + \
                  [(f["action"], "form") for f in p["forms"] if f["action"].startswith("http")] + \
                  [(a["href"], "link") for a in p["links"] if a["href"].startswith("http")]
        for u, how in targets:
            host = host_of(u)
            gw = next((g["name"] for g in brands()["gateways"] if in_domain_list(host, g["domains"])), None)
            if gw:
                gateways.setdefault(gw, {"name": gw, "domain": host, "via": how})
            elif how != "script" and registered(host) != home:
                label = next((a["text"] for a in p["links"] if a["href"] == u), "")
                if how == "form" or PAY_TEXT.search(label) or re.search(r"pay|checkout|gateway", u, re.I):
                    links.append({"url": u, "domain": registered(host), "label": label, "via": how})
    links = list({x["url"]: x for x in links}.values())
    if upis and "UPI" not in modes:
        modes.insert(0, "UPI")
    if any(q.get("upi") for q in qr):
        modes.append("UPI QR")
    if accounts:
        modes.append("Bank account transfer")
    if gateways:
        modes.append("Payment gateway")
    if wallets and "Cryptocurrency/virtual assets" not in modes:
        modes.append("Cryptocurrency/virtual assets")
    if links:
        modes.append("Payment links")
    names = sorted({u["name"] for u in upis.values() if u["name"]} | ({m.strip() for m in NAMED.findall(text)} if (accounts or upis) else set()))
    card_form = any(re.search(r"card.?(?:no|num)|cvv|expiry", i["name"] + " " + i["label"], re.I) for p in ok for f in p["forms"] for i in f["inputs"])
    return {"modes": modes, "upis": list(upis.values()), "bank_accounts": accounts, "ifsc": ifsc, "wallets": wallets, "gateways": list(gateways.values()),
            "links": links, "qr": qr, "beneficiaries": names, "card_form": card_form,
            "asks_payment": bool(upis or accounts or wallets or gateways or links or card_form or "Gift cards/vouchers" in modes)}


def identifiers(pay: dict) -> list[tuple[str, str]]:
    return [("upi", u["upi"]) for u in pay["upis"]] + [("bank_account", a) for a in pay["bank_accounts"]] + [("crypto", w) for w in pay["wallets"]]
