"""Draft notices in DOCX and PDF, built from the officer's confirmed category and the stored evidence."""
import hashlib
from functools import lru_cache
from xml.sax.saxutils import escape

import yaml
from docx import Document
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.shared import Cm, Pt
from PIL import Image as PILImage
from reportlab.lib.enums import TA_CENTER
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import cm
from reportlab.platypus import Image, KeepTogether, PageBreak, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

from . import db, settings

DRAFT = "DRAFT FOR REVIEW. Not valid until signed by the authorised officer."


@lru_cache
def config() -> dict:
    return yaml.safe_load((settings.CONFIG_DIR / "notices.yaml").read_text(encoding="utf-8"))


def _plain(v, fallback="Not available") -> str:
    """The built-in PDF fonts cover Latin text only, so other scripts point to the screenshot instead."""
    v = str(v or "").replace("₹", "Rs. ").replace("–", "-").replace("’", "'").replace("“", '"').replace("”", '"')
    try:
        v.encode("cp1252")
    except UnicodeEncodeError:
        return "In another script, see the screenshot"
    return v or fallback


def addressees(d: dict, kind: str, host: str) -> list[dict]:
    """Who can act on the notice, with the published abuse contact when there is one."""
    if kind == "profile":
        return [{"role": "Platform", "name": f"The Grievance Officer, {host}", "contact": ""}]
    reg, h = d["net"]["registration"], d["net"]["hosting"] or {}
    out = [{"role": "Registrar", "name": f"The Grievance Officer, {reg['registrar']}", "contact": reg["abuse_email"] or ""}] if reg["registrar"] else []
    if h.get("org"):
        out.append({"role": "Hosting provider", "name": f"The Grievance Officer, {h['org']}", "contact": ""})
    return out or [{"role": "Intermediary", "name": f"The intermediary hosting {host}", "contact": ""}]


def content(site: dict, run: dict, d: dict, flags: list[dict], evidence: list[dict], template: str, to: dict, ref: str) -> dict:
    cfg, t = config(), config()["templates"][template]
    authority = db.get_setting("authority") or {"office": "Cyber Crime Wing, Tamil Nadu Police", "address": "Chennai, Tamil Nadu"}
    page, pay, net, host = d["pages"][0], d["payment"], d["net"], d["net"]["hosting"] or {}
    accounts = [u["upi"] + (f" ({u['name']})" if u["name"] else "") for u in pay["upis"]] + pay["bank_accounts"] + pay["wallets"]
    details = [("URL to be removed", site["url"]), ("Final address", page["final_url"]), ("Page title", page["title"]), ("Verified website type", site["final_type"]),
               ("Verified fraud type", site["final_fraud"]), ("Domain registered on", net["registration"]["created"]), ("Registrar", net["registration"]["registrar"]),
               ("Server address and host", f"{host['ip']}, {host.get('org') or 'unknown provider'}" if host else None), ("Payment identifiers shown", ", ".join(accounts)),
               ("NCRP complaints", ", ".join(c["complaint_id"] for c in site["complaints"][:10])),
               ("Verified by", f"{site['reviewed_by']}, {site['reviewed_at'][:16].replace('T', ' ')} IST"), ("Officer's remarks", site["remarks"])]
    if net.get("simulated"):
        details.append(("Note", "Practice website. Registration and hosting details are simulated."))
    who = {"Registrar": "suspend the domain name", "Hosting provider": "remove or disable access to the website", "Platform": "remove or disable access to the account or content"}.get(to["role"], "remove or disable access to the content")
    return {
        "office": authority["office"], "address": authority["address"], "ref": ref, "date": db.now()[:10], "to": to,
        "subject": f"Intimation under Section 79(3)(b) of the Information Technology Act, 2000: {t['title']}",
        "paras": [
            f"This office examined the website listed below after complaints from the public. An officer has reviewed the evidence and confirmed that the website {t['act']}.",
            f"Legal basis: {cfg['basis']}", f"Nature of the unlawful act: {t['title']}. Provisions attracted: {t['law']}."],
        "details": [(k, _plain(v)) for k, v in details if v or k in ("Domain registered on", "Registrar")],
        "grounds": [_plain(f"{f['name']}: {f['reason']}" + (f" ({f['evidence'][:160]})" if f["evidence"] else "")) for f in flags],
        "direction": [f"You are asked to {who} within {cfg['hours']} hours of receiving this intimation, without disturbing the evidence.",
                      "Preserve the related registration, access and payment records for 180 days, or longer if a court or authorised agency requires it.",
                      "Confirm the action taken to this office in writing."],
        "evidence": [({"html": "Page source", "qr": "QR code"}.get(e["kind"], "Screenshot"), _plain(e["url"]), e["captured_at"][:19].replace("T", " "), e["sha256"]) for e in evidence],
        "signatory": cfg["signatory"], "shot": next((settings.EVIDENCE_DIR / e["path"] for e in evidence if e["kind"] == "screenshot"), None)}


def _shot_size(path, width: float, max_height: float):
    """Crop very tall screenshots for the page; the full image stays in the evidence store."""
    im = PILImage.open(path).convert("RGB")
    limit = int(im.width * max_height / width)
    if im.height > limit:
        im = im.crop((0, 0, im.width, limit))
    out = path.with_name(path.stem + "-notice.jpg")
    im.save(out, quality=85)
    return out, width, width * im.height / im.width


def write_docx(c: dict, path) -> None:
    doc = Document()
    for s in doc.sections:
        s.page_width, s.page_height = Cm(21), Cm(29.7)
        s.left_margin = s.right_margin = Cm(2.3)
        s.header.paragraphs[0].text = DRAFT
        s.header.paragraphs[0].alignment = WD_ALIGN_PARAGRAPH.CENTER
    doc.styles["Normal"].font.name, doc.styles["Normal"].font.size = "Times New Roman", Pt(11)

    def para(text, bold=False, center=False, style=None):
        p = doc.add_paragraph(style=style)
        p.add_run(text).bold = bold
        p.paragraph_format.space_after = Pt(6)
        if center:
            p.alignment = WD_ALIGN_PARAGRAPH.CENTER
        return p

    def table(rows, widths, header=None):
        t = doc.add_table(rows=0, cols=len(widths), style="Table Grid")
        for r in ([header] if header else []) + rows:
            cells = t.add_row().cells
            for i, v in enumerate(r):
                cells[i].width = Cm(widths[i])
                run = cells[i].paragraphs[0].add_run(str(v))
                run.font.size = Pt(9 if header else 10)
                run.bold = r is header or (not header and i == 0)
        doc.add_paragraph()
    para(c["office"], True, True).runs[0].font.size = Pt(14)
    para(c["address"], center=True)
    para(f"Reference: {c['ref']}\nDate: {c['date']}")
    para(f"To\n{c['to']['name']}" + (f"\n{c['to']['contact']}" if c["to"]["contact"] else ""))
    para("Subject: " + c["subject"], True)
    for i, x in enumerate(c["paras"], 1):
        para(f"{i}. {x}")
    table(c["details"], [5, 11.4])
    para("Grounds confirmed on review", True)
    for g in c["grounds"]:
        para(g, style="List Bullet")
    para("Action requested", True)
    for g in c["direction"]:
        para(g, style="List Number")
    para("\n\nSignature: ______________________\nName and designation: ______________________")
    para(c["signatory"])
    doc.add_page_break()
    para("Annexure: evidence record", True)
    table([list(e) for e in c["evidence"]], [2.2, 5, 3.2, 6], ["Type", "Address", "Captured (IST)", "SHA-256"])
    if c["shot"] and c["shot"].exists():
        img, _, _ = _shot_size(c["shot"], 16, 15)
        doc.add_picture(str(img), width=Cm(16))
    doc.save(path)


def write_pdf(c: dict, path) -> None:
    base = ParagraphStyle("b", fontName="Times-Roman", fontSize=11, leading=14, spaceAfter=5)
    bold, small = ParagraphStyle("h", base, fontName="Times-Bold"), ParagraphStyle("s", base, fontSize=8.5, leading=11, spaceAfter=0, wordWrap="CJK")
    cell, head = ParagraphStyle("c", base, fontSize=10, leading=13, spaceAfter=0), ParagraphStyle("t", bold, fontSize=14, alignment=TA_CENTER)
    P = lambda t, s=base: Paragraph(escape(str(t)).replace("\n", "<br/>"), s)
    grid = TableStyle([("GRID", (0, 0), (-1, -1), 0.5, "#777777"), ("VALIGN", (0, 0), (-1, -1), "TOP")])
    cellb = ParagraphStyle("cb", cell, fontName="Times-Bold")
    el = [P(c["office"], head), P(c["address"], ParagraphStyle("a", base, alignment=TA_CENTER)), P(f"Reference: {c['ref']}\nDate: {c['date']}"),
          P(f"To\n{c['to']['name']}" + (f"\n{c['to']['contact']}" if c["to"]["contact"] else "")), P("Subject: " + c["subject"], bold)]
    el += [P(f"{i}. {x}") for i, x in enumerate(c["paras"], 1)]
    el += [Table([[P(a, cellb), P(b, ParagraphStyle("w", cell, wordWrap="CJK") if " " not in b else cell)] for a, b in c["details"]], [5 * cm, 11.4 * cm], style=grid), Spacer(1, 10), P("Grounds confirmed on review", bold)]
    el += [Paragraph(escape(g), base, bulletText="•") for g in c["grounds"]]
    el += [P("Action requested", bold)] + [P(f"{i}. {g}") for i, g in enumerate(c["direction"], 1)]
    el += [KeepTogether([Spacer(1, 18), P("Signature: ______________________\nName and designation: ______________________"), P(c["signatory"])]), PageBreak(),
           P("Annexure: evidence record", bold), Table([[P(x, small) for x in r] for r in [("Type", "Address", "Captured (IST)", "SHA-256"), *c["evidence"]]], [2.2 * cm, 5 * cm, 3.2 * cm, 6 * cm], style=grid, repeatRows=1), Spacer(1, 12)]
    if c["shot"] and c["shot"].exists():
        img, w, h = _shot_size(c["shot"], 16, 14)
        el.append(Image(str(img), w * cm, h * cm))

    def frame(cv, doc):
        cv.setFont("Times-Bold", 9)
        cv.drawCentredString(A4[0] / 2, A4[1] - 1.2 * cm, DRAFT)
        cv.setFont("Times-Roman", 9)
        cv.drawCentredString(A4[0] / 2, 1 * cm, f"{c['ref']}  |  Page {doc.page}")
    SimpleDocTemplate(str(path), pagesize=A4, leftMargin=2.3 * cm, rightMargin=2.3 * cm, topMargin=2 * cm, bottomMargin=2 * cm, title=c["subject"], author=c["office"]).build(el, onFirstPage=frame, onLaterPages=frame)


def create(site: dict, run: dict, d: dict, flags: list[dict], evidence: list[dict], template: str, to_index: int, user: str) -> int:
    options = addressees(d, site["kind"], site["host"])
    to = options[min(max(to_index, 0), len(options) - 1)]
    n = (db.row("SELECT MAX(id) n FROM notices")["n"] or 0) + 1
    ref = f"CCW/79(3)(b)/{db.now()[:4]}/{n:04d}"
    c = content(site, run, d, flags, evidence, template, to, ref)
    stem = settings.NOTICE_DIR / f"notice-{n:04d}"
    docx, pdf = stem.with_suffix(".docx"), stem.with_suffix(".pdf")
    write_docx(c, docx)
    write_pdf(c, pdf)
    sha = lambda p: hashlib.sha256(p.read_bytes()).hexdigest()
    return db.execute("INSERT INTO notices(site_id,ref,template,addressee,docx_path,pdf_path,docx_sha256,pdf_sha256,created_by,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)",
                      (site["id"], ref, template, f"{to['role']}: {to['name']}", docx.name, pdf.name, sha(docx), sha(pdf), user, db.now()))
