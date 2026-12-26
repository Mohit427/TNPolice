"""URL and domain helpers. Works offline: tldextract uses its bundled suffix list."""
import ipaddress
import re
from urllib.parse import urlsplit

import tldextract

_extract = tldextract.TLDExtract(suffix_list_urls=(), cache_dir=None, include_psl_private_domains=True)
_extract_icann = tldextract.TLDExtract(suffix_list_urls=(), cache_dir=None)
RESERVED_TLDS = {"test", "example"}  # reserved by RFC 2606, used by the demo sites

SOCIAL = {
    "instagram.com": "instagram", "facebook.com": "facebook", "fb.com": "facebook", "fb.me": "facebook",
    "t.me": "telegram", "telegram.me": "telegram", "telegram.dog": "telegram",
    "wa.me": "whatsapp", "whatsapp.com": "whatsapp",
    "twitter.com": "x", "x.com": "x", "youtube.com": "youtube", "youtu.be": "youtube",
    "linkedin.com": "linkedin", "threads.net": "threads", "snapchat.com": "snapchat",
}


def refang(text: str) -> str:
    """Undo the usual ways people break links so they are not clickable: hxxp, [.], (dot)."""
    text = re.sub(r"\bh(?:xx|\*\*|tt)p(s?)\s*(?:\[:\]|:)\s*//", r"http\1://", text, flags=re.I)
    text = re.sub(r"\s*[\[\(\{]\s*(?:\.|dot)\s*[\]\)\}]\s*", ".", text, flags=re.I)
    text = re.sub(r"(?<=[a-z0-9])\s+dot\s+(?=(?:com|in|net|org|xyz|top|online|site|shop|info|co)\b)", ".", text, flags=re.I)
    return text


def split_host(host: str) -> tuple[str, str]:
    """Return (label, suffix) of the registrable domain; ('', '') when it is not a domain."""
    host = host.lower().strip(".")
    last = host.rsplit(".", 1)[-1]
    if last in RESERVED_TLDS and "." in host:
        return host.split(".")[-2], last
    e = _extract(host)
    return (e.domain, e.suffix) if e.suffix and e.domain else ("", "")


def registered(host: str) -> str:
    label, suffix = split_host(host)
    return f"{label}.{suffix}" if label else host.lower()


def registry_domain(host: str) -> str:
    """The domain a registrar sold. For a site on a shared platform this is the platform's own domain."""
    if host.rsplit(".", 1)[-1] in RESERVED_TLDS:
        return registered(host)
    e = _extract_icann(host)
    return f"{e.domain}.{e.suffix}" if e.suffix and e.domain else host.lower()


def is_domain(host: str) -> bool:
    return bool(split_host(host)[0]) and bool(re.fullmatch(r"[\w.-]+", host))


def is_ip(host: str) -> bool:
    try:
        ipaddress.ip_address(host)
        return True
    except ValueError:
        return False


def normalise_url(url: str) -> str:
    url = url.strip()
    if not re.match(r"https?://", url, re.I):
        url = "http://" + url
    p = urlsplit(url)
    host = (p.hostname or "").lower()
    port = f":{p.port}" if p.port else ""
    return f"{p.scheme.lower()}://{host}{port}{p.path or '/'}" + (f"?{p.query}" if p.query else "")


def url_key(url: str) -> str:
    """Same page, whether written with http or https, www or not, trailing slash or not."""
    p = urlsplit(normalise_url(url))
    host = p.netloc.removeprefix("www.")
    return host + (p.path.rstrip("/") or "") + (f"?{p.query}" if p.query else "")


def host_of(url: str) -> str:
    return (urlsplit(normalise_url(url)).hostname or "").lower()


def social_platform(host: str) -> str | None:
    return SOCIAL.get(registry_domain(host))
