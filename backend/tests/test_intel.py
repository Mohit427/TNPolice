import pytest

from backend.app import db, intel


@pytest.mark.parametrize("domain,how", [
    ("nilabank.test", "TLD variation"), ("nila-bank.example", "Hyphen variation"), ("ni1abank.test", "Look-alike characters"),
    ("nilabnak.test", "Typographical variation"), ("nilabank-kyc.test", "Contains the name"), ("paytrn.com", "Look-alike characters"),
    ("sbi-rewards.top", "Contains the name"), ("sbikyc.xyz", "Contains the name"),
])
def test_lookalikes(domain, how):
    assert how in {x["how"] for x in intel.lookalikes(domain)}


@pytest.mark.parametrize("domain", ["nilabank.example", "paytm.com", "greenleaf-books.in", "sbicycles.com", "retail.sbi.co.in"])
def test_not_lookalikes(domain):
    assert not [x for x in intel.lookalikes(domain) if x["kind"] == "brand"]


def test_blacklist_levels():
    sid = db.row("SELECT id FROM blacklist_sources WHERE name='Internal blacklist'")["id"]
    db.execute("DELETE FROM blacklist_entries")
    db.execute("UPDATE blacklist_sources SET entries=0, last_sync=NULL")
    assert intel.blacklist("http://bad.top/", "bad.top")["status"] == "Unknown"  # nothing loaded, so we can't say
    intel.load_source(sid, "value,status,category,reason,listed_at\nbad.top,Confirmed Blacklisted,Phishing,Unit case,2026-01-01\n")
    assert intel.blacklist("http://bad.top/x", "bad.top")["status"] == "Confirmed Blacklisted"
    assert intel.blacklist("http://good.top/", "good.top")["status"] == "Not Found"


def test_feed_page_does_not_blacklist_whole_platform():
    sid = db.row("SELECT id FROM blacklist_sources WHERE name='Internal blacklist'")["id"]
    intel.load_source(sid, "https://shared.top/evil/page.html\nhttps://solo.top/\n")
    assert intel.blacklist("http://shared.top/", "shared.top")["yes_no"] == "No"
    assert intel.blacklist("https://shared.top/evil/page.html", "shared.top")["yes_no"] == "Yes"
    assert intel.blacklist("http://solo.top/a", "solo.top")["yes_no"] == "Yes"
    intel.load_source(sid, "")


def test_whitelist_covers_subdomains_but_not_lookalikes():
    assert intel.whitelisted("mail.google.com") and intel.whitelisted("tn.gov.in")
    assert not intel.whitelisted("google.com.evil.top")


def test_free_platform_page_is_not_whitelisted_by_parent():
    intel.set_domain("sites.google.com", "Blacklisted")
    assert not intel.whitelisted("sites.google.com")
    db.execute("DELETE FROM domain_intel WHERE domain='sites.google.com'")
