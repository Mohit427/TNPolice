import pytest

from backend.app import classify, risk

SHOP = "Greenleaf Books. New arrivals in Tamil and English. Order online or visit our shop."
LOW, HIGH = {"level": "Low", "items": []}, {"level": "Critical", "items": []}


def case(text, outcome="OK"):
    return risk.Case("http://a.test/", "a.test", "website", [{"outcome": outcome, "title": "Shop", "text": text, "forms": []}], {"age_days": 10}, {"modes": []}, [], {}, {}, {}, [])


def ai(typ, quote):
    return lambda *a, **k: {"website_type": typ, "fraud_type": "Undetermined", "reason": "because", "quote": quote}


@pytest.mark.parametrize("quote", ["words that are not there", "New arrivals in Tamil"])
def test_ai_cannot_call_a_low_risk_shop_fake(monkeypatch, quote):
    monkeypatch.setattr(classify.llm, "ask_json", ai("Fake website", quote))
    assert classify.classify(case(SHOP), LOW, "")["type"] == classify.BENIGN


def test_ai_needs_a_real_quote_to_change_a_category(monkeypatch):
    c = case("Spin the wheel here")  # one weak keyword, so the rules are not sure
    monkeypatch.setattr(classify.llm, "ask_json", ai("Fraudulent payment website", "pay the tax first"))
    assert classify.classify(c, HIGH, "")["type"] == "Scam/fraud landing page"
    monkeypatch.setattr(classify.llm, "ask_json", ai("Fraudulent payment website", "spin the wheel"))
    got = classify.classify(c, HIGH, "")
    assert got["type"] == "Fraudulent payment website" and got["agreement"] is False


def test_ai_cannot_clear_a_risky_site_or_judge_an_unread_one(monkeypatch):
    monkeypatch.setattr(classify.llm, "ask_json", ai(classify.BENIGN, "claim your prize"))
    assert classify.classify(case("Spin the wheel to claim your prize"), HIGH, "")["type"] != classify.BENIGN
    monkeypatch.setattr(classify.llm, "ask_json", ai("Phishing website", "booked tickets"))
    assert classify.classify(case("", "Domain expired"), LOW, "I booked tickets")["type"] == classify.UNSURE
