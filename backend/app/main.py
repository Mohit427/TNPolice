"""The web API. It listens on this computer only and also serves the dashboard."""
import json
import re
from contextlib import asynccontextmanager

import httpx
from fastapi import Cookie, Depends, FastAPI, File, HTTPException, Response, UploadFile
from fastapi.responses import FileResponse, JSONResponse, PlainTextResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field
from starlette.middleware.trustedhost import TrustedHostMiddleware

from . import auth, configdata, correlate, db, demo, export, importer, intel, llm, monitor, notices, online, payments, pipeline, risk, settings
from .domains import registered

XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
MAX_UPLOAD = 25 * 1024 * 1024


@asynccontextmanager
async def lifespan(_):
    db.init()
    configdata.seed()
    auth.seed_users()
    if settings.ONLINE:
        online.start()
        yield
        return
    for s in db.rows("SELECT id FROM blacklist_sources WHERE kind='file' AND enabled=1 AND last_sync IS NULL"):
        try:
            intel.sync_source(s["id"])
        except OSError:
            pass
    if settings.DEMO_MODE:
        demo.state["evolved"] = db.get_setting("demo_evolved", False)
        demo.start()
    pipeline.start_worker()
    monitor.start(pipeline.enqueue)
    yield


app = FastAPI(title="Cyber Patrol", lifespan=lifespan, docs_url="/api/docs", openapi_url="/api/openapi.json")
app.add_middleware(TrustedHostMiddleware, allowed_hosts=["*"] if settings.ONLINE else ["127.0.0.1", "localhost", "testserver"])
analyst, officer, admin = auth.need("analyst"), auth.need("officer"), auth.need("admin")


ONLINE_WRITES = re.compile(r"/api/(login|logout|signup|sites/\d+/(review|monitor|notices|flags/\d+)|notices/\d+/sent|alerts/\d+/seen)")


@app.middleware("http")
async def headers(request, call_next):
    path = request.url.path
    if settings.ONLINE:
        online.seen(request)
    if settings.ONLINE and path.startswith("/api/") and (path == "/api/users" or request.method not in ("GET", "HEAD") and not ONLINE_WRITES.fullmatch(path)):
        r = JSONResponse({"detail": "This is switched off in the online demo. It works in the installed app."}, 403)
    else:
        r = await call_next(request)
    r.headers["X-Content-Type-Options"] = "nosniff"
    r.headers["X-Frame-Options"] = "DENY"
    r.headers["Referrer-Policy"] = "no-referrer"
    if not request.url.path.startswith("/api/docs"):
        r.headers["Content-Security-Policy"] = "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'"
    return r


def found(x, what="record"):
    if not x:
        raise HTTPException(404, f"This {what} does not exist.")
    return x


# ---------- sign-in ----------
class Login(BaseModel):
    username: str
    password: str


@app.get("/api/public")
def public():
    return {"demo": settings.DEMO_MODE, "online": settings.ONLINE, "demo_password": auth.DEMO_PASSWORD if settings.DEMO_MODE else None}


@app.post("/api/login")
def login(b: Login, response: Response):
    token, u = auth.login(b.username.strip().lower(), b.password)
    response.set_cookie("patrol_session", token, httponly=True, samesite="strict", secure=settings.ONLINE, max_age=12 * 3600)
    db.audit(u["username"], "Signed in")
    return {"id": u["id"], "username": u["username"], "name": u["name"], "role": u["role"]}


class SignUp(BaseModel):
    name: str
    username: str
    password: str


@app.post("/api/signup")
def signup(b: SignUp):
    u = auth.signup(b.name, b.username, b.password)
    db.audit(u["username"], "Created account")
    return u


@app.post("/api/logout")
def logout(response: Response, patrol_session: str | None = Cookie(None)):
    auth.logout(patrol_session)
    response.delete_cookie("patrol_session")
    return {"ok": True}


@app.get("/api/me")
def me(u=Depends(analyst)):
    return u


class Account(BaseModel):
    role: str = Field(pattern="^(analyst|officer|admin)$")
    approved: bool


@app.get("/api/users")
def users(u=Depends(admin)):
    return db.rows("SELECT id, username, name, role, approved FROM users ORDER BY approved, username")


@app.put("/api/users/{uid}")
def change_user(uid: int, b: Account, u=Depends(admin)):
    old = found(db.row("SELECT * FROM users WHERE id=?", (uid,)), "account")
    if uid == u["id"]:
        raise HTTPException(409, "You can't change your own account. Ask another administrator.")
    db.execute("UPDATE users SET role=?, approved=? WHERE id=?", (b.role, int(b.approved), uid))
    if not b.approved:
        db.execute("DELETE FROM sessions WHERE user_id=?", (uid,))
    db.audit(u["username"], "Changed account", old["username"], f"{b.role}, {'approved' if b.approved else 'blocked'}")
    return {"ok": True}


# ---------- overview ----------
@app.get("/api/status")
def status(u=Depends(analyst)):
    cur = pipeline.progress["current"]
    label = None
    if cur:
        r = db.row("SELECT complaint_id x FROM complaints WHERE id=?" if cur["kind"] == "complaint" else "SELECT url x FROM sites WHERE id=?", (cur["id"],))
        label = r and r["x"]
    return {"waiting": pipeline.jobs.qsize(), "done": pipeline.progress["done"], "total": pipeline.progress["total"],
            "current": cur and {**cur, "label": label}, "ai": {"available": False, "reason": ""} if settings.ONLINE else llm.status(), "demo": settings.DEMO_MODE and not settings.ONLINE, "online": settings.ONLINE,
            "alerts": db.row("SELECT COUNT(*) n FROM alerts WHERE ack_at IS NULL")["n"]}


@app.get("/api/overview")
def overview(u=Depends(analyst)):
    one = lambda q: db.row(q)["n"]
    return {
        "complaints": one("SELECT COUNT(*) n FROM complaints"), "indicators": one("SELECT COUNT(*) n FROM indicators"),
        "sites": one("SELECT COUNT(*) n FROM sites"), "pending": one("SELECT COUNT(*) n FROM sites WHERE verification='Pending' AND current_run IS NOT NULL"),
        "confirmed": one("SELECT COUNT(*) n FROM sites WHERE verification='Confirmed'"), "monitored": one("SELECT COUNT(*) n FROM sites WHERE monitored=1"),
        "notices": one("SELECT COUNT(*) n FROM notices"), "amount": db.row("SELECT COALESCE(SUM(amount),0) n FROM complaints")["n"],
        "levels": db.rows("SELECT r.level, COUNT(*) n FROM sites s JOIN runs r ON r.id=s.current_run GROUP BY r.level"),
        "types": db.rows("SELECT COALESCE(s.final_type,r.ai_type) name, COUNT(*) n FROM sites s JOIN runs r ON r.id=s.current_run GROUP BY 1 ORDER BY n DESC LIMIT 8"),
        "indicator_types": db.rows("SELECT type name, COUNT(*) n FROM indicators GROUP BY type ORDER BY n DESC"),
        "top_flags": db.rows("SELECT f.name, COUNT(*) n FROM flags f JOIN sites s ON s.current_run=f.run_id GROUP BY f.name ORDER BY n DESC LIMIT 8"),
        "repeat": db.rows("""SELECT i.type, i.value, COUNT(DISTINCT s.complaint_id) n FROM indicators i JOIN indicator_sources s ON s.indicator_id=i.id
            WHERE i.type NOT IN ('url','ifsc','transaction_ref') GROUP BY i.id HAVING n>1 ORDER BY n DESC, i.type LIMIT 10""")}


# ---------- complaints ----------
def _import(name: str, blob: bytes, user: str) -> dict:
    try:
        r = importer.import_file(name, blob, user)
    except importer.BadFile as e:
        raise HTTPException(422, str(e))
    for c in r["complaints"]:
        pipeline.enqueue("complaint", c)
    db.audit(user, "Imported complaints", name, f"{r['added']} added, {r['skipped']} skipped")
    return {k: v for k, v in r.items() if k != "complaints"}


@app.post("/api/imports")
def upload(file: UploadFile = File(...), u=Depends(analyst)):
    blob = file.file.read(MAX_UPLOAD + 1)
    if len(blob) > MAX_UPLOAD:
        raise HTTPException(413, "The file is larger than 25 MB. Split it and upload the parts.")
    return _import(file.filename or "upload", blob, u["username"])


@app.get("/api/complaints")
def complaints(q: str = "", offset: int = 0, u=Depends(analyst)):
    like = f"%{q}%"
    where = "WHERE c.complaint_id LIKE ? OR c.narrative LIKE ? OR c.suspect LIKE ? OR c.district LIKE ?"
    items = db.rows(f"""SELECT c.id,c.complaint_id,c.reported_on,c.category,c.subcategory,c.district,c.amount,substr(c.narrative,1,240) narrative,c.extraction,
        (SELECT COUNT(*) FROM indicator_sources s WHERE s.complaint_id=c.id) indicators FROM complaints c {where} ORDER BY c.reported_on DESC, c.id DESC LIMIT 50 OFFSET ?""", (like,) * 4 + (max(offset, 0),))
    return {"items": items, "total": db.row(f"SELECT COUNT(*) n FROM complaints c {where}", (like,) * 4)["n"]}


@app.get("/api/complaints/{cid}")
def complaint(cid: int, u=Depends(analyst)):
    c = found(db.row("SELECT * FROM complaints WHERE id=?", (cid,)), "complaint")
    c["suspect"], c["extraction"] = json.loads(c["suspect"]), json.loads(c["extraction"] or "null")
    c["indicators"] = db.rows("""SELECT i.id,i.type,i.value,i.norm,s.field,s.method,s.confidence,s.context,
        (SELECT COUNT(DISTINCT x.complaint_id) FROM indicator_sources x WHERE x.indicator_id=i.id) complaints
        FROM indicator_sources s JOIN indicators i ON i.id=s.indicator_id WHERE s.complaint_id=? ORDER BY i.type""", (cid,))
    sites = {s["key"]: s for s in db.rows("SELECT s.id,s.key,r.level FROM sites s LEFT JOIN runs r ON r.id=s.current_run")}
    for i in c["indicators"]:
        s = sites.get(i["norm"]) if i["type"] in ("url", "social_url") else None
        i["site_id"], i["level"] = (s["id"], s["level"]) if s else (None, None)
    return c


@app.get("/api/indicators")
def indicators(q: str = "", type: str = "", u=Depends(analyst)):
    return db.rows("""SELECT i.id,i.type,i.value,i.first_seen,i.last_seen,COUNT(DISTINCT s.complaint_id) complaints, GROUP_CONCAT(DISTINCT c.complaint_id) ids
        FROM indicators i JOIN indicator_sources s ON s.indicator_id=i.id JOIN complaints c ON c.id=s.complaint_id
        WHERE i.value LIKE ? AND (?='' OR i.type=?) GROUP BY i.id ORDER BY complaints DESC, i.id DESC LIMIT 300""", (f"%{q}%", type, type))


# ---------- websites ----------
class NewSite(BaseModel):
    url: str = Field(min_length=4, max_length=2000)


@app.get("/api/sites")
def sites(u=Depends(analyst)):
    out = db.rows("""SELECT s.id,s.url,s.domain,s.kind,s.status,s.monitored,s.verification,s.final_type,s.availability,s.last_checked,s.error,
        r.score,r.percentage,r.payment_score,r.level,r.ai_type,r.ai_confidence,json_extract(r.data,'$.domain_status.status') domain_status, json_extract(r.data,'$.action') action,
        (SELECT COUNT(DISTINCT x.complaint_id) FROM indicators i JOIN indicator_sources x ON x.indicator_id=i.id WHERE i.type IN ('url','social_url','domain') AND i.norm IN (s.key, s.domain)) complaints
        FROM sites s LEFT JOIN runs r ON r.id=s.current_run ORDER BY COALESCE(r.score,-1) DESC, s.id""")
    return out


@app.post("/api/sites")
def add_site(b: NewSite, u=Depends(analyst)):
    try:
        sid = pipeline.add_site(b.url)
    except ValueError:
        sid = None
    host = sid and db.row("SELECT host FROM sites WHERE id=?", (sid,))["host"]
    if not sid or "." not in host:
        raise HTTPException(422, "This does not look like a web address.")
    if db.row("SELECT status FROM sites WHERE id=?", (sid,))["status"] == "queued":
        pipeline.enqueue("site", sid)
    db.audit(u["username"], "Added website", b.url)
    return {"id": sid}


def _site(sid: int) -> dict:
    s = found(db.row("SELECT * FROM sites WHERE id=?", (sid,)), "website")
    s["complaints"] = intel.complaints_for(s["domain"] if s["kind"] == "website" else "", s["key"])
    return s


def _verified_scores(flags: list[dict], d: dict) -> dict:
    """Scores after the officer has thrown out flags they disagree with."""
    kept = [f for f in flags if f["officer_state"] != "rejected"]
    unread = all(p["outcome"] != "OK" for p in d["pages"]) and d["domain_status"]["status"] != "Whitelisted or Benign"
    r = risk.summarise(kept, d["risk"]["applicable_rules"], unread)
    return {k: r[k] for k in ("score", "percentage", "level", "flags")} | {"payment": r["payment"]}


@app.get("/api/sites/{sid}")
def site(sid: int, u=Depends(analyst)):
    s = _site(sid)
    run = db.row("SELECT * FROM runs WHERE id=?", (s["current_run"],))
    last = db.row("SELECT id FROM runs WHERE site_id=? ORDER BY id DESC", (sid,))
    s["trace"] = db.rows("SELECT at,step,status,detail FROM trace WHERE run_id=? ORDER BY id", (last["id"],)) if last else []
    s["alerts"] = db.rows("SELECT * FROM alerts WHERE site_id=? ORDER BY id DESC", (sid,))
    s["reviews"] = db.rows("SELECT * FROM reviews WHERE site_id=? ORDER BY id DESC", (sid,))
    s["notices"] = db.rows("SELECT * FROM notices WHERE site_id=? ORDER BY id DESC", (sid,))
    s["history"] = db.rows("SELECT id,kind,finished_at,score,level FROM runs WHERE site_id=? AND finished_at IS NOT NULL ORDER BY id", (sid,))
    if run:
        d = json.loads(run["data"])
        d.pop("fingerprint_text", None)
        for p in d["pages"]:
            p["text"] = p["text"][:3000]
            for k in ("scripts", "images", "links"):
                p.pop(k, None)
        s["flags"] = db.rows("SELECT * FROM flags WHERE run_id=? ORDER BY weight DESC", (run["id"],))
        s["evidence"] = db.rows("SELECT * FROM evidence WHERE run_id=? ORDER BY id", (run["id"],))
        s["run"] = {**{k: run[k] for k in ("id", "finished_at", "score", "percentage", "payment_score", "level", "ai_type", "ai_fraud", "ai_confidence")}, "data": d}
        s["verified"] = _verified_scores(s["flags"], d)
        if s["kind"] == "website":  # links are looked up again, because a later case may have added some
            known = [(k["kind"], k["value"]) for k in db.rows("SELECT DISTINCT kind, value FROM known_infra WHERE domain=?", (s["domain"],))]
            d["related"] = correlate.related(s["domain"], known, payments.identifiers(d["payment"]), s["key"])
        s["addressees"] = notices.addressees(d, s["kind"], s["host"])
    return s


@app.post("/api/sites/{sid}/recheck")
def recheck(sid: int, u=Depends(analyst)):
    s = _site(sid)
    if s["status"] in ("queued", "running", "rechecking"):
        raise HTTPException(409, "This website is already being checked.")
    db.execute("UPDATE sites SET status='rechecking' WHERE id=?", (sid,))
    pipeline.enqueue("recheck", sid)
    db.audit(u["username"], "Requested a new check", s["url"])
    return {"ok": True}


class Toggle(BaseModel):
    on: bool


@app.post("/api/sites/{sid}/monitor")
def set_monitor(sid: int, b: Toggle, u=Depends(analyst)):
    s = _site(sid)
    db.execute("UPDATE sites SET monitored=? WHERE id=?", (int(b.on), sid))
    db.audit(u["username"], "Started monitoring" if b.on else "Stopped monitoring", s["url"])
    return {"ok": True}


class Review(BaseModel):
    decision: str = Field(pattern="^(accept|modify|reject|examine|benign)$")
    final_type: str = ""
    final_fraud: str = ""
    remarks: str = Field("", max_length=4000)
    supporting: str = Field("", max_length=4000)


@app.post("/api/sites/{sid}/review")
def review(sid: int, b: Review, u=Depends(analyst)):
    s = _site(sid)
    run = db.row("SELECT * FROM runs WHERE id=?", (s["current_run"],))
    if not run:
        raise HTTPException(409, "Wait for the check to finish before reviewing.")
    if b.decision != "accept" and not b.remarks.strip():
        raise HTTPException(422, "Add a remark that explains this decision.")
    types, frauds = {c["name"] for c in configdata.categories("website_types")}, {c["name"] for c in configdata.categories("fraud_types")}
    typ, fraud = (run["ai_type"], run["ai_fraud"]) if b.decision == "accept" else (b.final_type, b.final_fraud)
    if b.decision == "benign":
        typ, fraud = "Benign/legitimate website", "None (benign)"
    if b.decision == "modify" and (typ not in types or fraud not in frauds):
        raise HTTPException(422, "Choose a website type and a fraud type from the list.")
    if b.decision in ("reject", "examine"):
        typ = fraud = None
    state = {"accept": "Confirmed", "modify": "Confirmed", "benign": "Confirmed", "reject": "Rejected", "examine": "Requires Further Examination"}[b.decision]
    with db.tx() as con:
        con.execute("INSERT INTO reviews(site_id,run_id,decision,final_type,final_fraud,remarks,supporting,by_user,at) VALUES(?,?,?,?,?,?,?,?,?)",
                    (sid, run["id"], b.decision, typ, fraud, b.remarks, b.supporting, u["username"], db.now()))
        con.execute("UPDATE sites SET verification=?,final_type=?,final_fraud=?,remarks=?,reviewed_by=?,reviewed_at=?,reviewed_run=? WHERE id=?",
                    (state, typ, fraud, b.remarks, u["name"], db.now(), run["id"], sid))
    entry = db.row("SELECT status FROM domain_intel WHERE domain=?", (s["domain"],))
    if s["kind"] == "website" and state == "Confirmed" and (not entry or entry["status"] in ("Previously Reported", "Whitelisted")):
        benign = (typ or "").startswith("Benign")
        intel.set_domain(s["domain"], "Whitelisted" if benign else "Previously Reported", category=typ, source=f"Verified by {u['name']}", notes=b.remarks or typ)
    db.audit(u["username"], f"Review: {b.decision}", s["url"], f"{typ or ''} {b.remarks}".strip())
    return {"ok": True, "verification": state}


class FlagState(BaseModel):
    state: str = Field(pattern="^(confirmed|rejected|unreviewed)$")


@app.post("/api/sites/{sid}/flags/{fid}")
def flag_state(sid: int, fid: int, b: FlagState, u=Depends(analyst)):
    f = found(db.row("SELECT f.* FROM flags f JOIN runs r ON r.id=f.run_id WHERE f.id=? AND r.site_id=?", (fid, sid)), "flag")
    db.execute("UPDATE flags SET officer_state=? WHERE id=?", (b.state, fid))
    db.audit(u["username"], f"Flag {b.state}", _site(sid)["url"], f["name"])
    return {"ok": True}


class NoticeReq(BaseModel):
    addressee: int = 0


@app.post("/api/sites/{sid}/notices")
def make_notice(sid: int, b: NoticeReq, u=Depends(officer)):
    s = _site(sid)
    if s["verification"] != "Confirmed" or (s["final_type"] or "").startswith("Benign"):
        raise HTTPException(409, "A notice needs a category confirmed by an officer first.")
    run = db.row("SELECT * FROM runs WHERE id=?", (s["reviewed_run"],))
    flags = db.rows("SELECT * FROM flags WHERE run_id=? AND officer_state='confirmed' ORDER BY weight DESC", (run["id"],))
    if not flags:
        raise HTTPException(409, "Confirm at least one red flag. The notice lists only the flags an officer has confirmed.")
    bad = [e for e in export.check_integrity(sid) if e["run_id"] == run["id"] and not e["ok"]]
    if bad:
        raise HTTPException(409, "Stored evidence no longer matches its hash, so a notice cannot be drafted from it.")
    tpl = next((c["notice_template"] for c in configdata.categories("website_types") if c["name"] == s["final_type"]), "") or "cheating"
    nid = notices.create(s, run, json.loads(run["data"]), flags, db.rows("SELECT * FROM evidence WHERE run_id=? ORDER BY id", (run["id"],)), tpl if tpl in notices.config()["templates"] else "cheating", b.addressee, u["username"])
    n = db.row("SELECT * FROM notices WHERE id=?", (nid,))
    db.audit(u["username"], "Drafted notice", s["url"], n["ref"])
    return n


@app.get("/api/notices/{nid}/{fmt}")
def notice_file(nid: int, fmt: str, u=Depends(analyst)):
    n = found(db.row("SELECT * FROM notices WHERE id=?", (nid,)), "notice")
    if fmt not in ("docx", "pdf"):
        raise HTTPException(404)
    return FileResponse(settings.NOTICE_DIR / n[f"{fmt}_path"], filename=n[f"{fmt}_path"])


@app.post("/api/notices/{nid}/sent")
def notice_sent(nid: int, u=Depends(officer)):
    """Record that the signed notice went out. The app never sends anything itself."""
    n = found(db.row("SELECT n.*, s.domain, s.kind FROM notices n JOIN sites s ON s.id=n.site_id WHERE n.id=?", (nid,)), "notice")
    db.execute("UPDATE notices SET sent_by=?, sent_at=? WHERE id=?", (u["username"], db.now(), nid))
    if n["kind"] == "website":
        intel.set_domain(n["domain"], "Previously Actioned", reference=n["ref"], action_taken=f"Notice {n['ref']} to {n['addressee']}", action_date=db.now()[:10])
    db.execute("UPDATE sites SET monitored=1 WHERE id=?", (n["site_id"],))
    db.audit(u["username"], "Recorded notice as issued", n["ref"])
    return {"ok": True}


@app.get("/api/sites/{sid}/integrity")
def integrity(sid: int, u=Depends(analyst)):
    _site(sid)
    items = export.check_integrity(sid)
    db.audit(u["username"], "Checked evidence integrity", str(sid), f"{sum(e['ok'] for e in items)}/{len(items)} intact")
    return items


@app.get("/api/sites/{sid}/bundle")
def bundle(sid: int, u=Depends(analyst)):
    s = _site(sid)
    db.audit(u["username"], "Downloaded evidence bundle", s["url"])
    return Response(export.bundle(s), media_type="application/zip", headers={"Content-Disposition": f'attachment; filename="evidence-{re.sub(r"[^a-z0-9.-]", "_", s["domain"])}.zip"'})


@app.get("/api/evidence/{eid}")
def evidence(eid: int, u=Depends(analyst)):
    e = found(db.row("SELECT * FROM evidence WHERE id=?", (eid,)), "file")
    f = settings.EVIDENCE_DIR / e["path"]
    if not f.exists():
        raise HTTPException(404, "The evidence file is missing from this computer.")
    if e["kind"] == "html":  # shown as text so code from a scam page never runs here
        return PlainTextResponse(f.read_text(encoding="utf-8", errors="replace"))
    return FileResponse(f, media_type="image/png")


@app.get("/api/export/{what}.{fmt}")
def export_file(what: str, fmt: str, u=Depends(analyst)):
    if what == "websites":
        recs = [export.record(s) for s in db.rows("SELECT * FROM sites ORDER BY id")]
    elif what == "alerts":
        recs = db.rows("SELECT a.created_at Date, s.url URL, a.kind Change, a.severity Severity, a.before Before, a.after After, a.message Message, a.ack_by 'Seen by' FROM alerts a JOIN sites s ON s.id=a.site_id ORDER BY a.id DESC")
    elif what == "indicators":
        recs = db.rows("SELECT i.type Type, i.value Value, c.complaint_id 'Complaint ID', s.field Field, s.method Method, s.confidence Confidence, s.context Context FROM indicator_sources s JOIN indicators i ON i.id=s.indicator_id JOIN complaints c ON c.id=s.complaint_id ORDER BY i.type, i.value")
    else:
        raise HTTPException(404)
    if fmt not in ("csv", "xlsx"):
        raise HTTPException(404)
    if not recs:
        raise HTTPException(409, "There is nothing to export yet.")
    db.audit(u["username"], "Exported", f"{what}.{fmt}", f"{len(recs)} rows")
    return Response(export.to_csv(recs) if fmt == "csv" else export.to_xlsx(recs, what.title()), media_type="text/csv" if fmt == "csv" else XLSX,
                    headers={"Content-Disposition": f'attachment; filename="{what}-{db.now()[:10]}.{fmt}"'})


# ---------- network, alerts, audit ----------
@app.get("/api/network")
def network(u=Depends(analyst)):
    return correlate.network()


@app.get("/api/alerts")
def alerts(u=Depends(analyst)):
    return {"items": db.rows("SELECT a.*, s.url, s.domain FROM alerts a JOIN sites s ON s.id=a.site_id ORDER BY a.ack_at IS NOT NULL, a.id DESC LIMIT 300"),
            "monitored": db.rows("SELECT s.id,s.url,s.domain,s.last_checked,s.availability,s.status,r.level FROM sites s LEFT JOIN runs r ON r.id=s.current_run WHERE monitored=1 ORDER BY s.last_checked DESC"),
            "hours": db.get_setting("monitor_hours", 24)}


@app.post("/api/alerts/{aid}/seen")
def seen(aid: int, u=Depends(analyst)):
    db.execute("UPDATE alerts SET ack_by=?, ack_at=? WHERE id=?", (u["username"], db.now(), aid))
    return {"ok": True}


@app.get("/api/audit")
def audit(u=Depends(officer)):
    return {"check": db.verify_audit(), "items": db.rows("SELECT * FROM audit ORDER BY id DESC LIMIT 300")}


# ---------- settings ----------
@app.get("/api/settings")
def get_settings(u=Depends(analyst)):
    return {"thresholds": configdata.thresholds(), "rules": configdata.rules(False), "website_types": configdata.categories("website_types"), "fraud_types": configdata.categories("fraud_types"),
            "sources": db.rows("SELECT * FROM blacklist_sources ORDER BY id"), "monitor_hours": db.get_setting("monitor_hours", 24), "ai": llm.status(True), "templates": {k: v["title"] for k, v in notices.config()["templates"].items()},
            "authority": db.get_setting("authority") or {"office": "Cyber Crime Wing, Tamil Nadu Police", "address": "Chennai, Tamil Nadu"},
            "domains": db.rows("SELECT * FROM domain_intel ORDER BY status='Whitelisted', updated_at DESC LIMIT 300")}


class Prefs(BaseModel):
    thresholds: dict[str, float] | None = None
    monitor_hours: int | None = Field(None, ge=1, le=720)
    llm_enabled: bool | None = None
    llm_model: str | None = None
    authority: dict[str, str] | None = None


@app.put("/api/settings")
def put_settings(b: Prefs, u=Depends(admin)):
    if b.thresholds is not None:
        t = b.thresholds
        if set(t) != {"medium", "high", "critical"} or not 0 < t["medium"] < t["high"] < t["critical"] <= 100:
            raise HTTPException(422, "Thresholds must rise from Medium to High to Critical, between 0 and 100.")
    for k, v in b.model_dump(exclude_none=True).items():
        db.set_setting(k, v)
        db.audit(u["username"], "Changed setting", k, json.dumps(v))
    llm.status(True)
    return {"ok": True}


class Rule(BaseModel):
    name: str = Field(min_length=3, max_length=120)
    grp: str = "Website content"
    weight: float = Field(ge=0, le=100)
    enabled: bool = True
    target: str | None = Field(None, pattern="^(page|url|complaint)$")
    patterns: list[str] = []
    params: dict[str, float] = {}


def _check_patterns(ps: list[str]) -> None:
    for p in ps:
        try:
            re.compile(p)
        except re.error as e:
            raise HTTPException(422, f"The pattern “{p}” is not valid: {e}")


@app.put("/api/rules/{rid}")
def put_rule(rid: str, b: Rule, u=Depends(admin)):
    old = found(db.row("SELECT * FROM rules WHERE id=?", (rid,)), "rule")
    _check_patterns(b.patterns)
    patterns = b.patterns if old["kind"] == "pattern" else []
    db.execute("UPDATE rules SET weight=?, enabled=?, patterns=?, params=?, name=? WHERE id=?",
               (b.weight, int(b.enabled), json.dumps(patterns, ensure_ascii=False), json.dumps(b.params), b.name if old["custom"] else old["name"], rid))
    db.audit(u["username"], "Changed rule", old["name"], f"weight {old['weight']} to {b.weight}, {'on' if b.enabled else 'off'}")
    return {"ok": True}


@app.post("/api/rules")
def add_rule(b: Rule, u=Depends(admin)):
    if not b.patterns:
        raise HTTPException(422, "Add at least one word or pattern to look for.")
    _check_patterns(b.patterns)
    rid = "custom_" + re.sub(r"[^a-z0-9]+", "_", b.name.lower()).strip("_")[:40]
    if db.row("SELECT 1 x FROM rules WHERE id=?", (rid,)):
        raise HTTPException(409, "A rule with this name already exists.")
    db.execute("INSERT INTO rules(id,grp,name,weight,enabled,kind,target,patterns,params,position,custom) VALUES(?,?,?,?,?,'pattern',?,?,'{}',999,1)",
               (rid, b.grp, b.name, b.weight, int(b.enabled), b.target or "page", json.dumps(b.patterns, ensure_ascii=False)))
    db.audit(u["username"], "Added rule", b.name)
    return {"id": rid}


class Category(BaseModel):
    name: str = Field(min_length=3, max_length=80)
    kind: str = Field(pattern="^(website_types|fraud_types)$")
    keywords: list[str] = []
    notice_template: str = "cheating"


@app.post("/api/categories")
def add_category(b: Category, u=Depends(admin)):
    if db.row("SELECT 1 x FROM categories WHERE name=?", (b.name,)):
        raise HTTPException(409, "This category already exists.")
    db.execute("INSERT INTO categories(name,kind,keywords,notice_template,position,custom) VALUES(?,?,?,?,50,1)",
               (b.name, b.kind, json.dumps([k for k in b.keywords if k.strip()], ensure_ascii=False), b.notice_template))
    db.audit(u["username"], "Added category", b.name)
    return {"ok": True}


class Source(BaseModel):
    name: str = Field(min_length=2, max_length=80)
    kind: str = Field(pattern="^(file|url)$")
    location: str = ""
    reliability: int = Field(70, ge=0, le=100)
    default_status: str = Field("Reported", pattern="^(Confirmed Blacklisted|Reported|Suspected)$")


@app.post("/api/sources")
def add_source(b: Source, u=Depends(admin)):
    if b.kind == "url" and not b.location.startswith("https://"):
        raise HTTPException(422, "A feed address must start with https://")
    if db.row("SELECT 1 x FROM blacklist_sources WHERE name=?", (b.name,)):
        raise HTTPException(409, "A source with this name already exists.")
    sid = db.execute("INSERT INTO blacklist_sources(name,kind,location,reliability,default_status,enabled) VALUES(?,?,?,?,?,1)", (b.name, b.kind, b.location, b.reliability, b.default_status))
    db.audit(u["username"], "Added blacklist source", b.name)
    return {"id": sid}


@app.post("/api/sources/{sid}/enabled")
def source_enabled(sid: int, b: Toggle, u=Depends(admin)):
    s = found(db.row("SELECT * FROM blacklist_sources WHERE id=?", (sid,)), "source")
    db.execute("UPDATE blacklist_sources SET enabled=? WHERE id=?", (int(b.on), sid))
    db.audit(u["username"], "Turned source " + ("on" if b.on else "off"), s["name"])
    return {"ok": True}


@app.post("/api/sources/{sid}/sync")
def source_sync(sid: int, u=Depends(admin)):
    s = found(db.row("SELECT * FROM blacklist_sources WHERE id=?", (sid,)), "source")
    try:
        n = intel.sync_source(sid)
    except (httpx.HTTPError, OSError) as e:
        raise HTTPException(502, f"The source could not be read ({type(e).__name__}). The old entries are still in use.")
    db.audit(u["username"], "Synced source", s["name"], f"{n} entries")
    return {"entries": n}


@app.post("/api/sources/{sid}/upload")
def source_upload(sid: int, file: UploadFile = File(...), u=Depends(admin)):
    s = found(db.row("SELECT * FROM blacklist_sources WHERE id=?", (sid,)), "source")
    n = intel.load_source(sid, file.file.read(MAX_UPLOAD).decode("utf-8-sig", "replace"))
    db.audit(u["username"], "Uploaded list", s["name"], f"{n} entries")
    return {"entries": n}


class DomainEntry(BaseModel):
    domain: str = Field(min_length=3, max_length=253)
    status: str = Field(pattern="^(Previously Reported|Blacklisted|Under Monitoring|Previously Actioned|Whitelisted)$")
    notes: str = ""


@app.post("/api/domains")
def put_domain(b: DomainEntry, u=Depends(officer)):
    dom = registered(b.domain.strip().lower().split("://")[-1].split("/")[0])
    if "." not in dom:
        raise HTTPException(422, "Enter a domain such as example.com.")
    intel.set_domain(dom, b.status, notes=b.notes, source=f"Added by {u['name']}")
    db.audit(u["username"], f"Domain set to {b.status}", dom, b.notes)
    return {"ok": True}


# ---------- demo ----------
@app.post("/api/demo/load")
def demo_load(u=Depends(analyst)):
    if not settings.DEMO_MODE:
        raise HTTPException(404)
    f = settings.DEMO_DIR / "ncrp_sample.xlsx"
    return _import(f.name, f.read_bytes(), u["username"])


@app.post("/api/demo/evolve")
def demo_evolve(u=Depends(analyst)):
    """Make a practice site change its server and UPI ID, then check it again, to show the alerts."""
    if not settings.DEMO_MODE:
        raise HTTPException(404)
    s = db.row("SELECT id,status FROM sites WHERE domain='growfast-invest.test' AND current_run IS NOT NULL")
    if not s or s["status"] != "done":
        raise HTTPException(409, "Load the sample complaints and wait for them to finish first.")
    demo.state["evolved"] = not demo.state["evolved"]
    db.set_setting("demo_evolved", demo.state["evolved"])
    db.execute("UPDATE sites SET status='rechecking', monitored=1 WHERE id=?", (s["id"],))
    pipeline.enqueue("recheck", s["id"])
    return {"id": s["id"]}


DIST = settings.ROOT / "frontend" / "dist"
if DIST.exists():
    app.mount("/assets", StaticFiles(directory=DIST / "assets"), name="assets")

    @app.get("/{path:path}", include_in_schema=False)
    def spa(path: str):
        if path.startswith("api/"):
            raise HTTPException(404)
        f = (DIST / path).resolve()
        return FileResponse(f if path and f.is_file() and DIST.resolve() in f.parents else DIST / "index.html")
