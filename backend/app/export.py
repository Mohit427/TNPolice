"""The consolidated record for each website, and its CSV, XLSX and evidence-bundle exports."""
import csv
import hashlib
import io
import json
import re
import zipfile

import openpyxl
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter

from . import db, settings
from .intel import complaints_for

FIELDS = ["Complaint ID", "URL", "Final URL", "Domain", "Domain Status", "Website Type", "Fraud Type", "Blacklist Status", "Blacklist Source", "Domain Age", "Hosting/IP",
          "Payment Mode", "Payment Gateway", "Payment Identifiers", "Anonymous Transfer", "Suspicious Payment Indicator", "Payment Red Flags", "Payment Risk Percentage",
          "Website Red Flags", "Red-Flag Percentage", "Weighted Risk Score", "Risk Level", "AI Confidence", "Evidence Available", "Screenshot SHA-256", "Human Verification",
          "Verified Type", "Reviewer Remarks", "Action Recommended", "Access Result", "Date/Time"]


def record(s: dict) -> dict:
    run = db.row("SELECT * FROM runs WHERE id=?", (s["current_run"],))
    cids = ", ".join(c["complaint_id"] for c in complaints_for(s["domain"] if s["kind"] == "website" else "", s["key"]))
    base = {**dict.fromkeys(FIELDS, ""), "Complaint ID": cids, "URL": s["url"], "Domain": s["domain"], "Human Verification": s["verification"], "Reviewer Remarks": s["remarks"] or ""}
    if not run:
        return base
    d = json.loads(run["data"])
    flags = db.rows("SELECT * FROM flags WHERE run_id=? AND officer_state<>'rejected'", (run["id"],))
    pay, site_ = [f for f in flags if f["grp"] == "Payment"], [f for f in flags if f["grp"] != "Payment"]
    p, h, bl, ids = d["pages"][0], d["net"]["hosting"] or {}, d["blacklist"], {f["rule_id"] for f in flags}
    names = lambda fs: f"{len(fs)}" + (": " + "; ".join(f["name"] for f in fs) if fs else "")
    age = d["net"]["age_days"]
    shot = p["screenshot"]
    return {**base, "Final URL": p["final_url"] or "", "Domain Status": ", ".join(d["domain_status"]["all"]), "Website Type": run["ai_type"], "Fraud Type": run["ai_fraud"],
            "Blacklist Status": bl["yes_no"], "Blacklist Source": ", ".join(m["source"] for m in bl["matches"]),
            "Domain Age": f"{age} days (registered {d['net']['registration']['created']})" if age is not None else "Unknown",
            "Hosting/IP": f"{h['ip']}, {h.get('org') or 'unknown'} {h.get('asn') or ''}".strip() if h else "Not resolved", "Payment Mode": ", ".join(d["payment"]["modes"]) or "None seen",
            "Payment Gateway": ", ".join(g["name"] for g in d["payment"]["gateways"]) or "Not identified",
            "Payment Identifiers": ", ".join([u["upi"] for u in d["payment"]["upis"]] + d["payment"]["bank_accounts"] + d["payment"]["wallets"]),
            "Anonymous Transfer": "Yes" if "anon_transfer" in ids else "No", "Suspicious Payment Indicator": "Yes" if pay else "No", "Payment Red Flags": names(pay),
            "Payment Risk Percentage": run["payment_score"], "Website Red Flags": names(site_), "Red-Flag Percentage": run["percentage"], "Weighted Risk Score": run["score"], "Risk Level": run["level"],
            "AI Confidence": f"{round(run['ai_confidence'] * 100)}%", "Evidence Available": "Yes" if shot else "No", "Screenshot SHA-256": shot["sha256"] if shot else "",
            "Verified Type": s["final_type"] or "", "Action Recommended": d["action"], "Access Result": p["outcome"], "Date/Time": p["accessed_at"].replace("T", " ")[:19]}


def _safe(v):
    """Stop text copied from a website from running as a spreadsheet formula."""
    return "'" + v if isinstance(v, str) and re.match(r"[=+\-@\t\r]", v) else v


def to_csv(records: list[dict]) -> bytes:
    buf = io.StringIO()
    w = csv.DictWriter(buf, records[0].keys() if records else FIELDS)
    w.writeheader()
    w.writerows({k: _safe(v) for k, v in r.items()} for r in records)
    return buf.getvalue().encode("utf-8-sig")


def to_xlsx(records: list[dict], title: str = "Websites") -> bytes:
    wb = openpyxl.Workbook()
    ws, head = wb.active, list(records[0].keys() if records else FIELDS)
    ws.title = title
    ws.append(head)
    for r in records:
        ws.append([openpyxl.cell.cell.ILLEGAL_CHARACTERS_RE.sub("", v) if isinstance(v, str) else v for v in map(_safe, r.values())])
    fills = {"Critical": "F4B6B6", "High": "F9D5B0", "Medium": "FBEDB4", "Low": "CFE8CF"}
    for c in ws[1]:
        c.font, c.fill, c.alignment = Font(bold=True, color="FFFFFF"), PatternFill("solid", fgColor="1F3A5F"), Alignment(wrap_text=True, vertical="top")
    for i, name in enumerate(head, 1):
        longest = max([len(name)] + [len(str(r[name] or "")) for r in records])
        ws.column_dimensions[get_column_letter(i)].width = min(max(longest + 2, 12), 44)
        for row in range(2, len(records) + 2):
            cell = ws.cell(row, i)
            cell.alignment = Alignment(wrap_text=True, vertical="top")
            if name == "Risk Level" and cell.value in fills:
                cell.fill = PatternFill("solid", fgColor=fills[cell.value])
    ws.freeze_panes, ws.auto_filter.ref = "C2", ws.dimensions
    out = io.BytesIO()
    wb.save(out)
    return out.getvalue()


def check_integrity(site_id: int) -> list[dict]:
    """Hash every stored file again and compare it with the hash taken at capture."""
    out = []
    for e in db.rows("SELECT e.* FROM evidence e JOIN runs r ON r.id=e.run_id WHERE r.site_id=? ORDER BY e.id", (site_id,)):
        f = settings.EVIDENCE_DIR / e["path"]
        actual = hashlib.sha256(f.read_bytes()).hexdigest() if f.exists() else None
        out.append({**e, "ok": actual == e["sha256"], "problem": None if actual == e["sha256"] else "File is missing" if actual is None else "File was changed after capture"})
    return out


def bundle(site: dict) -> bytes:
    buf, items = io.BytesIO(), check_integrity(site["id"])
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("record.json", json.dumps(record(site), indent=2, ensure_ascii=False))
        for e in items:
            if (f := settings.EVIDENCE_DIR / e["path"]).exists():
                z.write(f, "evidence/" + e["path"])
        for n in db.rows("SELECT * FROM notices WHERE site_id=?", (site["id"],)):
            z.write(settings.NOTICE_DIR / n["pdf_path"], "notices/" + n["pdf_path"])
        z.writestr("manifest-sha256.csv", to_csv([{"file": e["path"], "type": e["kind"], "address": e["url"], "captured_at": e["captured_at"], "sha256": e["sha256"], "verified": "Yes" if e["ok"] else e["problem"]} for e in items] or [{"file": ""}]))
    return buf.getvalue()
