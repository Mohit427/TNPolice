import json

import httpx

from backend.app import extract, llm


def test_cut_off_answer_is_tried_again(monkeypatch):
    replies = ['{"summary": "The vic', json.dumps({"summary": "ok"})]
    monkeypatch.setattr(llm, "status", lambda *a: {"available": True, "model": "m"})
    monkeypatch.setattr(httpx, "post", lambda url, **k: httpx.Response(200, json={"message": {"content": replies.pop(0)}}, request=httpx.Request("POST", url)))
    assert llm.ask_json("s", "c", {}) == {"summary": "ok"} and not replies


def test_known_identifiers_are_given_with_their_type(monkeypatch):
    seen = {}
    monkeypatch.setattr(llm, "ask_json", lambda s, c, schema: seen.update(c=c) or {"summary": "x", "indicators": []})
    extract.extract("I paid ravi.trades77@ybl", {})
    assert "- ravi.trades77@ybl: upi" in seen["c"]
