import json

import pytest

from backend.app import classify, db, demo, extract, importer, llm, pipeline, risk


@pytest.fixture(scope="module")
def cases():
    srv = demo.start()
    out = {}
    for h in ("growfast-invest.test", "growfast-invest.example", "greenleaf-books.example", "pm-solar-yojana.test", "cheap-tickets.test", "nilabank.example"):
        run = pipeline.investigate(pipeline.add_site("http://" + h))
        r = db.row("SELECT * FROM runs WHERE id=?", (run,))
        out[h] = {**r, "data": json.loads(r["data"]), "flags": {f["rule_id"] for f in db.rows("SELECT rule_id FROM flags WHERE run_id=?", (run,))}}
    srv.shutdown(); srv.server_close()
    return out


def test_scam_scores_far_above_shop(cases):
    assert cases["growfast-invest.test"]["level"] == "Critical"
    assert cases["greenleaf-books.example"]["level"] == "Low" and cases["nilabank.example"]["score"] == 0


def test_agent_follows_links_to_find_payment(cases):
    d = cases["growfast-invest.test"]["data"]
    assert any(p["final_url"].endswith("/deposit") for p in d["pages"][1:])
    assert {"unrealistic_offer", "personal_account", "multiple_payees"} <= cases["growfast-invest.test"]["flags"]


def test_second_site_is_linked_to_first(cases):
    assert {"content_match", "repeated_payee", "lookalike"} <= cases["growfast-invest.example"]["flags"]


def test_types(cases):
    assert cases["pm-solar-yojana.test"]["ai_type"] == "Fake government website"
    assert cases["greenleaf-books.example"]["ai_type"] == classify.BENIGN
    assert cases["cheap-tickets.test"]["data"]["pages"][0]["outcome"] == "Domain expired"


def test_unreadable_site_is_not_judged_on_content(cases):
    assert cases["cheap-tickets.test"]["level"] == "Unclear"  # not Low: nothing could be checked
    assert not {"false_claims", "weak_ssl"} & cases["cheap-tickets.test"]["flags"]


def test_score_formula():
    assert risk.combine([]) == 0 and risk.combine([50, 50]) == 75 and risk.combine([100, 10]) == 100


def test_disabled_rule_and_custom_pattern_rule():
    db.execute("INSERT INTO rules(id,grp,name,weight,enabled,kind,target,patterns,params,position,custom) VALUES('t','Website content','T',50,1,'pattern','complaint','[\"magic phrase\"]','{}',99,1)")
    c = risk.Case("http://a.top/", "a.top", "website", [], {"age_days": None, "registration": {"source": None, "created": None, "registrar": None, "registrant": None}, "dns": {"NS": []}, "hosting": None, "ssl": {}},
                  {"asks_payment": False, "upis": [], "bank_accounts": [], "wallets": []}, [], {"status": "Unknown", "matches": []}, {"entry": None, "complaints": [], "all": ["New"]}, {"shared": [], "payee_complaints": []}, [])
    assert "t" in {f["rule_id"] for f in risk.assess(c, "the magic phrase here")["items"]}
    db.execute("UPDATE rules SET enabled=0 WHERE id='t'")
    assert "t" not in {f["rule_id"] for f in risk.assess(c, "the magic phrase here")["items"]}
    db.execute("DELETE FROM rules WHERE id='t'")


def test_ai_values_must_be_in_the_text(monkeypatch):
    monkeypatch.setattr(llm, "ask_json", lambda *a, **k: {"summary": "s", "indicators": [
        {"type": "facebook", "value": "Kaveri Deals", "belongs_to": "suspect"}, {"type": "facebook", "value": "Invented Page", "belongs_to": "suspect"}]})
    hits, _ = extract.extract("I bought from a Facebook page called Kaveri Deals", {})
    assert [h.value for h in hits] == ["Kaveri Deals"]


@pytest.mark.parametrize("title,text,brand", [
    ("Nila National Bank | KYC", "Your account", "Nila National Bank"),
    ("QuickLoans", "Processing fee UPI: quickpay.desk@paytm", None),
    ("Corner Shop", "Pay with PhonePe or cash", None)])
def test_brand_claim_is_not_a_payment_mention(title, text, brand):
    c = risk.Case("http://a.test/", "a.test", "website", [{"outcome": "OK", "title": title, "text": text, "forms": []}], {}, {}, [], {}, {}, {}, [])
    got = risk.claimed_brand(c)
    assert (got and got["name"]) == brand


def test_agent_follows_a_redirect_to_the_real_site(monkeypatch):
    queued = []
    monkeypatch.setattr(pipeline, "enqueue", lambda k, i: queued.append(i))
    srv = demo.start()
    sid = pipeline.add_site("http://nilabank.test/")
    pipeline.investigate(sid)
    srv.shutdown(); srv.server_close()
    pipeline._follow_leads(sid)
    s = db.row("SELECT * FROM sites WHERE id=?", (queued[0],))
    assert s["domain"] == "nilabank-kyc.test" and "redirect" in s["origin"]
