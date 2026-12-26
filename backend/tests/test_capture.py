import pytest

from backend.app import capture, demo, netintel, payments, settings


@pytest.fixture(scope="module")
def pages():
    srv = demo.start()
    out = {}
    with capture.Browser(settings.EVIDENCE_DIR / "t") as b:
        for key, url in {"bank": "http://nilabank.test/", "deposit": "http://growfast-invest.test/deposit", "home": "http://growfast-invest.test/",
                         "captcha": "http://vip-lottery.test/", "dead": "http://cheap-tickets.test/", "local": "http://127.0.0.1:9100/",
                         "shop": "http://megadeal-bazaar.test/", "books": "http://greenleaf-books.example/", "loan": "http://quickrupee-loan.test/apply"}.items():
            out[key] = b.visit(url, key)
        page = b.ctx.new_page()
        page.goto("http://nilabank-kyc.test/verify")
        page.click("button", no_wait_after=True)
        page.wait_for_timeout(500)
        out["blocked"] = list(b.blocked)
    srv.shutdown(); srv.server_close()
    return out


def test_redirect_and_evidence(pages):
    p = pages["bank"]
    assert p["outcome"] == "OK" and p["final_url"] == "http://nilabank-kyc.test/verify"
    assert p["redirects"] == [{"url": "http://nilabank.test/", "status": 302}]
    f = settings.EVIDENCE_DIR / "t" / p["screenshot"]["path"]
    assert capture.sha256_file(f) == p["screenshot"]["sha256"]
    assert any(i["type"] == "password" for form in p["forms"] for i in form["inputs"])


def test_failures_are_named(pages):
    assert pages["captcha"]["outcome"] == "CAPTCHA/bot protection"
    assert pages["dead"]["outcome"] == "DNS resolution failure"
    assert pages["local"]["outcome"] == "Blocked by safety rules"


def test_form_submission_is_impossible(pages):
    assert {"why": "POST request", "host": "nilabank-kyc.test"} in pages["blocked"]


def test_qr_and_payment(pages):
    pay = payments.analyse([pages["home"], pages["deposit"]])
    ids = {u["upi"]: u for u in pay["upis"]}
    assert ids["ravi.trades77@ybl"]["name"] == "Ravi K" and "QR code" in ids["ravi.trades77@ybl"]["via"]
    assert "UPI QR" in pay["modes"]
    assert payments.analyse([pages["shop"]])["links"][0]["domain"] == "paysecure-gw.test"
    assert payments.analyse([pages["books"]])["gateways"][0]["name"] == "Razorpay"
    loan = payments.analyse([pages["loan"]])
    assert loan["bank_accounts"] == ["402100998877665"] and "Suresh Babu M" in loan["beneficiaries"]


def test_next_links(pages):
    assert capture.next_links(pages["home"], set())[0]["url"].endswith("/deposit")


@pytest.mark.parametrize("status,text,social,want", [
    (451, "", None, "Geo-blocked"), (200, "This domain has expired", None, "Domain expired"), (200, "This account is private", "instagram", "Private profile"),
    (200, "Your account has been suspended", None, "Account suspended"), (404, "nope", None, "Page unavailable (HTTP 404)"), (403, "no", None, "Access denied"),
    (200, "A normal page about captcha history. " * 60, None, "OK")])
def test_outcomes(status, text, social, want):
    assert capture.classify_outcome(status, "", text, [], "http://x/", social) == want


def test_parse_rdap():
    d = {"events": [{"eventAction": "registration", "eventDate": "2026-01-02T00:00:00Z"}], "nameservers": [{"ldhName": "NS1.X.COM"}],
         "entities": [{"roles": ["registrar"], "vcardArray": ["vcard", [["fn", {}, "text", "Reg Inc"]]],
                       "entities": [{"roles": ["abuse"], "vcardArray": ["vcard", [["email", {}, "text", "abuse@reg"]]]}]}]}
    r = netintel.parse_rdap(d)
    assert (r["registrar"], r["created"], r["abuse_email"], r["nameservers"]) == ("Reg Inc", "2026-01-02", "abuse@reg", ["ns1.x.com"])
