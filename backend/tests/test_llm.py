import json

import httpx

from backend.app import extract, llm


def test_cut_off_answer_is_tried_again(monkeypatch):
    replies = ['{"summary": "The vic', json.dumps({"summary": "ok"})]
    monkeypatch.setattr(llm, "status", lambda *a: {"available": True, "model": "m"})
    monkeypatch.setattr(httpx, "post", lambda url, **k: httpx.Response(200, json={"message": {"content": replies.pop(0)}}, request=httpx.Request("POST", url)))
    assert llm.ask_json("s", "c", {}) == {"summary": "ok"} and not replies


def test_victims_own_details_are_hidden_in_the_summary(monkeypatch):
    monkeypatch.setattr(llm, "ask_json", lambda *a, **k: {"summary": "The victim (9000077788) paid bad.guy@ybl", "indicators": []})
    _, s = extract.extract("My number is 90000 77788. I paid bad.guy@ybl", {})
    assert "77788" not in s and "bad.guy@ybl" in s


def test_known_identifiers_are_given_with_their_type(monkeypatch):
    seen = {}
    monkeypatch.setattr(llm, "ask_json", lambda s, c, schema: seen.update(c=c) or {"summary": "x", "indicators": []})
    extract.extract("I paid ravi.trades77@ybl", {})
    assert "- ravi.trades77@ybl: upi" in seen["c"]


def test_ai_is_shown_the_categories(monkeypatch):
    from backend.app import classify
    menu = classify._menu("website_types")
    assert "Gambling/betting-related website" in menu
    assert menu.index("Fake loan website") < menu.index("- Fake website")


def test_ai_cannot_hide_a_suspects_details(monkeypatch):
    values = ["royal365.pay@ybl", "help@cheap-tickets.test", "ravi@gmail.com"]
    monkeypatch.setattr(llm, "ask_json", lambda *a, **k: {"summary": "Paid royal365.pay@ybl", "indicators": [{"type": "upi", "value": v, "belongs_to": "victim"} for v in values]})
    hits, summary = extract.extract("Son paid royal365.pay@ybl on cheap-tickets.test. Mail help@cheap-tickets.test bounced. Sent from ravi@gmail.com", {"Suspect UPI/Account": "royal365.pay@ybl"})
    roles = {h.norm: h.role for h in hits}
    assert roles["royal365.pay@ybl"] == roles["help@cheap-tickets.test"] == "suspect" and roles["ravi@gmail.com"] == "victim"
    assert "royal365.pay@ybl" in summary
