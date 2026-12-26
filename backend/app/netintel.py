"""Domain, DNS, hosting and certificate details from public registries (RDAP, WHOIS, DNS, TLS)."""
import re
import socket
import ssl
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone

import certifi
import dns.exception
import dns.resolver
import httpx
from cryptography import x509
from cryptography.hazmat.primitives import hashes

from . import demo, settings
from .domains import is_ip, registry_domain

CDN = [("cloudflare", "Cloudflare"), ("cloudfront", "Amazon CloudFront"), ("akamai", "Akamai"), ("fastly", "Fastly"), ("sucuri", "Sucuri"),
       ("incapsula", "Imperva"), ("bunny", "Bunny CDN"), ("vercel", "Vercel"), ("netlify", "Netlify")]


def _date(s):
    return str(s)[:10] if s else None


def _vcard(entity: dict, key: str):
    for item in (entity.get("vcardArray") or [None, []])[1]:
        if item and item[0] == key and isinstance(item[3], str):
            return item[3]
    return None


def _walk(entities):
    for e in entities or []:
        yield e
        yield from _walk(e.get("entities"))


def parse_rdap(d: dict) -> dict:
    out = {"source": "RDAP", "registrar": None, "created": None, "expires": None, "updated": None, "status": d.get("status") or [],
           "abuse_email": None, "contact_email": None, "registrant": None, "nameservers": []}
    for ev in d.get("events") or []:
        key = {"registration": "created", "expiration": "expires", "last changed": "updated"}.get(ev.get("eventAction"))
        if key:
            out[key] = _date(ev.get("eventDate"))
    for e in _walk(d.get("entities")):
        roles = e.get("roles") or []
        if "registrar" in roles:
            out["registrar"] = _vcard(e, "fn") or e.get("handle")
        if "abuse" in roles:
            out["abuse_email"] = out["abuse_email"] or _vcard(e, "email")
        elif "registrant" in roles:
            out["registrant"] = _vcard(e, "org") or _vcard(e, "fn")
            out["contact_email"] = _vcard(e, "email")
    out["nameservers"] = sorted((n.get("ldhName") or "").lower().rstrip(".") for n in d.get("nameservers") or [] if n.get("ldhName"))
    return out


def _whois_query(server: str, q: str) -> str:
    with socket.create_connection((server, 43), timeout=8) as s:
        s.sendall((q + "\r\n").encode())
        out = b""
        while chunk := s.recv(4096):
            out += chunk
    return out.decode("utf-8", "replace")


def parse_whois(t: str) -> dict:
    def f(*names):
        for n in names:
            m = re.search(rf"^\s*{n}:\s*(\S.*)$", t, re.I | re.M)
            if m:
                return m.group(1).strip()
        return None
    return {"source": "WHOIS", "registrar": f("Registrar", "Sponsoring Registrar"), "created": _date(f("Creation Date", "Created On", "created")),
            "expires": _date(f("Registry Expiry Date", "Registrar Registration Expiration Date", "Expiry Date", "expires")),
            "updated": _date(f("Updated Date")), "status": [s.split()[0] for s in re.findall(r"^\s*Domain Status:\s*(.+)$", t, re.I | re.M)],
            "abuse_email": f("Registrar Abuse Contact Email"), "contact_email": f("Registrant Email"), "registrant": f("Registrant Organization", "Registrant Name"),
            "nameservers": sorted({n.lower().rstrip(".") for n in re.findall(r"^\s*Name Server:\s*(\S+)", t, re.I | re.M)})}


def registration(domain: str) -> dict:
    try:
        r = httpx.get(f"https://rdap.org/domain/{domain}", timeout=15, follow_redirects=True)
        if r.status_code == 200:
            return parse_rdap(r.json())
    except (httpx.HTTPError, ValueError):
        pass
    try:
        ref = re.search(r"^refer:\s*(\S+)", _whois_query("whois.iana.org", domain.rsplit(".", 1)[-1]), re.M)
        if ref:
            got = parse_whois(_whois_query(ref.group(1), domain))
            if got["registrar"] or got["created"]:
                return got
    except OSError:
        pass
    return {"source": None, "registrar": None, "created": None, "expires": None, "updated": None, "status": [], "abuse_email": None,
            "contact_email": None, "registrant": None, "nameservers": []}


def dns_records(host: str, domain: str) -> dict:
    res = dns.resolver.Resolver()
    res.lifetime = 6

    def q(name, typ):
        try:
            return sorted(r.to_text().strip('"').rstrip(".").lower() if typ != "TXT" else r.to_text().strip('"') for r in res.resolve(name, typ))
        except (dns.exception.DNSException, OSError):
            return []
    with ThreadPoolExecutor(6) as ex:
        jobs = {t: ex.submit(q, host if t in ("A", "AAAA", "CNAME") else domain, t) for t in ("A", "AAAA", "CNAME", "NS", "MX", "TXT")}
    out = {k: j.result() for k, j in jobs.items()}
    out["TXT"] = out["TXT"][:8]
    return out


def hosting(ip: str) -> dict:
    """ASN and network owner from Team Cymru's public DNS service."""
    out = {"ip": ip, "asn": None, "org": None, "country": None, "prefix": None}
    try:
        res = dns.resolver.Resolver()
        res.lifetime = 6
        rev = ".".join(reversed(ip.split(".")))
        a = res.resolve(f"{rev}.origin.asn.cymru.com", "TXT")[0].to_text().strip('"').split(" | ")
        asn = a[0].split()[0]
        out.update(asn=f"AS{asn}", prefix=a[1], country=a[2])
        out["org"] = res.resolve(f"AS{asn}.asn.cymru.com", "TXT")[0].to_text().strip('"').split(" | ")[-1]
    except (dns.exception.DNSException, OSError, IndexError):
        pass
    return out


def certificate(host: str) -> dict:
    out = {"present": False, "valid": None, "error": None, "issuer": None, "subject": None, "not_before": None, "not_after": None,
           "names": [], "fingerprint": None}

    trusted = ssl.create_default_context()
    trusted.load_verify_locations(certifi.where())  # Windows fetches some issuers only on demand, so its own store has gaps

    def fetch(ctx):
        with socket.create_connection((host, 443), timeout=8) as s, ctx.wrap_socket(s, server_hostname=host) as t:
            return t.getpeercert(True)
    try:
        der = fetch(trusted)
        out["valid"] = True
    except ssl.SSLCertVerificationError as e:
        out.update(valid=False, error=e.verify_message)
        ctx = ssl.create_default_context()  # read-only look at a certificate already known to be bad
        ctx.check_hostname, ctx.verify_mode = False, ssl.CERT_NONE
        try:
            der = fetch(ctx)
        except OSError:
            return out
    except OSError as e:
        out["error"] = f"No HTTPS service ({type(e).__name__})"
        return out
    c = x509.load_der_x509_certificate(der)
    name = lambda n: ", ".join(a.value for a in n if a.oid in (x509.NameOID.ORGANIZATION_NAME, x509.NameOID.COMMON_NAME))
    try:
        names = c.extensions.get_extension_for_class(x509.SubjectAlternativeName).value.get_values_for_type(x509.DNSName)
    except x509.ExtensionNotFound:
        names = []
    out.update(present=True, issuer=name(c.issuer), subject=name(c.subject), not_before=c.not_valid_before_utc.date().isoformat(),
               not_after=c.not_valid_after_utc.date().isoformat(), names=names[:30], fingerprint=c.fingerprint(hashes.SHA256()).hex())
    return out


def detect_cdn(info: dict, headers: dict) -> str | None:
    blob = " ".join([*info["dns"]["CNAME"], *info["dns"]["NS"], (info["hosting"] or {}).get("org") or "", *headers.values(),
                     "cloudflare" if "cf-ray" in headers else "", "cloudfront" if "x-amz-cf-id" in headers else ""]).lower()
    return next((label for key, label in CDN if key in blob), None)


def age_days(created: str | None) -> int | None:
    try:
        return (datetime.now(timezone.utc).date() - datetime.fromisoformat(created[:10]).date()).days
    except (TypeError, ValueError):
        return None


def lookup(host: str) -> dict:
    if settings.DEMO_MODE and demo.site(host):
        info = demo.intel(host)
    else:
        dom = registry_domain(host)
        empty = {"A": [host] if is_ip(host) else [], "AAAA": [], "CNAME": [], "NS": [], "MX": [], "TXT": []}
        with ThreadPoolExecutor(3) as ex:
            reg = ex.submit(registration, dom) if not is_ip(host) else None
            rec = ex.submit(dns_records, host, dom) if not is_ip(host) else None
            cert = ex.submit(certificate, host)
        records = rec.result() if rec else empty
        info = {"simulated": False, "queried_domain": dom, "registration": reg.result() if reg else registration_blank(), "dns": records,
                "hosting": hosting(records["A"][0]) if records["A"] else None, "ssl": cert.result()}
    info["age_days"] = age_days(info["registration"]["created"])
    return info


def registration_blank() -> dict:
    return {**parse_rdap({}), "source": None}
