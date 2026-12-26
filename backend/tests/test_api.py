import io
import json
import time
import zipfile

import openpyxl
import pytest
from fastapi.testclient import TestClient

from backend.app import auth, db, demo, settings
from backend.app.main import app


@pytest.fixture(scope="module")
def api():
    try:
        with TestClient(app) as c:
            yield c
    finally:  # later test files expect the practice sites in their original state, and the port free
        demo.state["evolved"] = False
        if demo.state.get("server"):
            demo.state["server"].shutdown()
            demo.state["server"].server_close()


def sign_in(c, user):
    assert c.post("/api/login", json={"username": user, "password": auth.DEMO_PASSWORD}).status_code == 200


def wait(c, limit=90):
    end = time.time() + limit
    while time.time() < end:
        s = c.get("/api/status").json()
        if not s["waiting"] and not s["current"]:
            return
        time.sleep(0.2)
    raise AssertionError("work did not finish")


def by_domain(c, d):
    return next(s for s in c.get("/api/sites").json() if s["domain"] == d)


def test_needs_sign_in(api):
    api.cookies.clear()
    assert api.get("/api/sites").status_code == 401
    assert api.post("/api/login", json={"username": "admin", "password": "no"}).status_code == 401


def test_whole_flow(api):
    sign_in(api, "analyst")
    up = api.post("/api/imports", files={"file": ("d.csv", "Complaint ID,Crime Additional Information\nF1,paid ravi.trades77@ybl on growfast-invest.test\nF2,cheated on greenleaf-books.example\n")})
    assert up.json()["added"] == 2
    wait(api)
    sid = by_domain(api, "growfast-invest.test")["id"]
    assert api.post(f"/api/sites/{sid}/notices", json={}).status_code == 403  # analysts can't issue notices

    sign_in(api, "officer")
    assert api.post(f"/api/sites/{sid}/notices", json={}).status_code == 409  # not verified yet
    before = api.get(f"/api/sites/{sid}").json()
    assert api.post(f"/api/sites/{sid}/review", json={"decision": "modify", "final_type": "Nonsense", "final_fraud": "x", "remarks": "r"}).status_code == 422
    assert api.post(f"/api/sites/{sid}/review", json={"decision": "accept", "remarks": "Checked"}).json()["verification"] == "Confirmed"
    assert api.post(f"/api/sites/{sid}/notices", json={}).status_code == 409  # no flag confirmed yet
    flags = before["flags"]
    api.post(f"/api/sites/{sid}/flags/{flags[0]['id']}", json={"state": "rejected"})
    api.post(f"/api/sites/{sid}/flags/{flags[1]['id']}", json={"state": "confirmed"})
    assert api.get(f"/api/sites/{sid}").json()["verified"]["score"] < before["run"]["score"]
    n = api.post(f"/api/sites/{sid}/notices", json={}).json()
    assert api.get(f"/api/notices/{n['id']}/pdf").content[:4] == b"%PDF"
    doc = zipfile.ZipFile(io.BytesIO(api.get(f"/api/notices/{n['id']}/docx").content)).read("word/document.xml").decode()
    assert flags[1]["name"] in doc and flags[0]["name"] not in doc  # only confirmed flags are in the notice
    assert api.post(f"/api/notices/{n['id']}/sent").status_code == 200

    api.post("/api/demo/evolve")
    wait(api)
    kinds = {a["kind"] for a in api.get("/api/alerts").json()["items"]}
    assert {"IP address", "Payment identifiers", "Hosting"} <= kinds
    after = api.get(f"/api/sites/{sid}").json()
    assert after["verification"] == "Confirmed" and next(f for f in after["flags"] if f["rule_id"] == flags[1]["rule_id"])["officer_state"] == "confirmed"

    wb = openpyxl.load_workbook(io.BytesIO(api.get("/api/export/websites.xlsx").content)).active
    assert wb["A1"].value == "Complaint ID" and wb.max_row >= 3
    z = zipfile.ZipFile(io.BytesIO(api.get(f"/api/sites/{sid}/bundle").content))
    assert "manifest-sha256.csv" in z.namelist() and any(x.startswith("notices/") for x in z.namelist())


def test_tampering_is_found_and_blocks_notice(api):
    sign_in(api, "officer")
    sid = by_domain(api, "growfast-invest.test")["id"]
    run = db.row("SELECT reviewed_run r FROM sites WHERE id=?", (sid,))["r"]
    e = db.row("SELECT * FROM evidence WHERE run_id=? AND kind='screenshot'", (run,))
    f = settings.EVIDENCE_DIR / e["path"]
    original = f.read_bytes()
    f.write_bytes(original + b"x")
    assert any(not x["ok"] for x in api.get(f"/api/sites/{sid}/integrity").json())
    assert api.post(f"/api/sites/{sid}/notices", json={}).status_code == 409
    f.write_bytes(original)


def test_settings_need_admin(api):
    sign_in(api, "officer")
    assert api.put("/api/settings", json={"monitor_hours": 6}).status_code == 403
    sign_in(api, "admin")
    assert api.put("/api/settings", json={"thresholds": {"medium": 50, "high": 40, "critical": 90}}).status_code == 422
    assert api.post("/api/rules", json={"name": "Bad pattern", "weight": 10, "patterns": ["("]}).status_code == 422
    assert api.post("/api/rules", json={"name": "Parcel scam words", "weight": 10, "patterns": ["parcel held"]}).status_code == 200
    assert api.post("/api/categories", json={"name": "Fake parcel website", "kind": "website_types"}).status_code == 200
    assert api.get("/api/audit").json()["check"]["ok"]


def test_bad_uploads_and_addresses(api):
    sign_in(api, "analyst")
    assert api.post("/api/imports", files={"file": ("a.txt", "x")}).status_code == 422
    assert api.post("/api/imports", files={"file": ("a.csv", "x,y\n1,2")}).status_code == 422
    assert api.post("/api/sites", json={"url": "not a url"}).status_code == 422
