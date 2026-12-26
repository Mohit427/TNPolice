"""Reads the daily complaint file (XLSX or CSV) and stores complaints and their indicators."""
import csv
import hashlib
import io
import json
import re

import openpyxl

from . import db, extract

ALIASES = {
    "complaint_id": ["complaintid", "acknowledgementno", "acknowledgmentno", "acknowledgementnumber", "ackno", "ncrpid",
                     "complaintno", "complaintnumber", "ncrpcomplaintid"],
    "narrative": ["crimeadditionalinformation", "crimeadditionalinfo", "additionalinformation", "additionalinfo",
                  "complaintdescription", "description", "narrative", "crimedetails", "incidentdetails"],
    "reported_on": ["complaintdate", "reportedon", "date", "reporteddate", "dateofcomplaint", "incidentdate"],
    "category": ["category", "crimecategory", "complaintcategory"],
    "subcategory": ["subcategory", "crimesubcategory", "complaintsubcategory"],
    "district": ["district", "policestation", "city"],
    "amount": ["amount", "amountlost", "fraudamount", "lostamount", "totalamount", "fraudulentamount"],
}


class BadFile(ValueError):
    pass


def _norm(h) -> str:
    return re.sub(r"[^a-z0-9]", "", str(h or "").lower())


def read_table(name: str, blob: bytes) -> tuple[list[str], list[list]]:
    if name.lower().endswith((".xlsx", ".xlsm")):
        try:
            ws = openpyxl.load_workbook(io.BytesIO(blob), read_only=True, data_only=True).active
            table = [list(r) for r in ws.iter_rows(values_only=True)]
        except Exception as e:
            raise BadFile("This XLSX file could not be opened. Save it again from Excel and retry.") from e
    elif name.lower().endswith(".csv"):
        for enc in ("utf-8-sig", "cp1252"):
            try:
                table = list(csv.reader(io.StringIO(blob.decode(enc))))
                break
            except UnicodeDecodeError:
                continue
        else:
            raise BadFile("This CSV file uses an unknown text encoding. Save it as UTF-8.")
    else:
        raise BadFile("Upload an .xlsx or .csv file.")
    # exports often start with title rows, so the header is the first row that names the narrative column
    for i, r in enumerate(table[:15]):
        if any(_norm(c) in ALIASES["narrative"] for c in r):
            return [str(c or "").strip() for c in r], [x for x in table[i + 1:] if any(c not in (None, "") for c in x)]
    raise BadFile('No "Crime Additional Information" column was found in the first 15 rows.')


def map_columns(header: list[str]) -> tuple[dict, dict]:
    mapping, suspect = {}, {}
    for i, h in enumerate(header):
        n = _norm(h)
        if re.search(r"suspect|accused|fraudster|beneficiary", n):
            suspect[h] = i
            continue
        for field, names in ALIASES.items():
            if n in names and field not in mapping:
                mapping[field] = i
    return mapping, suspect


def _amount(v):
    try:
        return float(re.sub(r"[^\d.]", "", str(v))) if v not in (None, "") else None
    except ValueError:
        return None


def import_file(name: str, blob: bytes, user: str) -> dict:
    header, body = read_table(name, blob)
    mapping, suspect_cols = map_columns(header)
    digest = hashlib.sha256(blob).hexdigest()
    used = {**{k: header[i] for k, i in mapping.items()}, "suspect_fields": list(suspect_cols)}
    ids, skipped = [], 0
    with db.tx() as con:
        imp = con.execute("INSERT INTO imports(filename,sha256,rows,added,skipped,mapping,created_at,created_by) VALUES(?,?,?,0,0,?,?,?)",
                          (name, digest, len(body), json.dumps(used), db.now(), user)).lastrowid
        for n, r in enumerate(body, 1):
            get = lambda f: r[mapping[f]] if f in mapping and mapping[f] < len(r) and r[mapping[f]] is not None else ""
            suspect = {h: str(r[i]).strip() for h, i in suspect_cols.items() if i < len(r) and r[i] not in (None, "")}
            narrative = str(get("narrative")).strip()
            cid = str(get("complaint_id")).strip().removesuffix(".0") or f"{digest[:8]}-{n}"
            if not narrative and not suspect:
                skipped += 1
                continue
            cur = con.execute(
                "INSERT OR IGNORE INTO complaints(complaint_id,import_id,reported_on,category,subcategory,district,amount,narrative,suspect,created_at)"
                " VALUES(?,?,?,?,?,?,?,?,?,?)",
                (cid, imp, str(get("reported_on"))[:10], str(get("category")), str(get("subcategory")), str(get("district")),
                 _amount(get("amount")), narrative, json.dumps(suspect, ensure_ascii=False), db.now()))
            if cur.rowcount:
                ids.append(cur.lastrowid)
            else:
                skipped += 1
        con.execute("UPDATE imports SET added=?, skipped=? WHERE id=?", (len(ids), skipped, imp))
    return {"import_id": imp, "rows": len(body), "added": len(ids), "skipped": skipped, "mapping": used, "complaints": ids}


def process_complaint(cid: int, use_ai: bool = True) -> list[dict]:
    """Extract and save the indicators of one complaint. The victim's own details are never stored as indicators."""
    c = db.row("SELECT * FROM complaints WHERE id=?", (cid,))
    hits, summary = extract.extract(c["narrative"], json.loads(c["suspect"]), use_ai)
    out, t = [], db.now()
    with db.tx() as con:
        for h in hits:
            if h.role == "victim":
                continue
            con.execute("INSERT INTO indicators(type,value,norm,first_seen,last_seen) VALUES(?,?,?,?,?) "
                        "ON CONFLICT(type,norm) DO UPDATE SET last_seen=excluded.last_seen", (h.type, h.value, h.norm, t, t))
            ind = con.execute("SELECT id FROM indicators WHERE type=? AND norm=?", (h.type, h.norm)).fetchone()["id"]
            con.execute("INSERT OR IGNORE INTO indicator_sources(indicator_id,complaint_id,field,method,confidence,context) VALUES(?,?,?,?,?,?)",
                        (ind, cid, h.field, h.method, h.confidence, h.context))
            out.append({"id": ind, "type": h.type, "value": h.value, "norm": h.norm})
        hidden = sum(h.role == "victim" for h in hits)
        con.execute("UPDATE complaints SET ai_summary=?, extraction=? WHERE id=?",
                    (summary, json.dumps({"found": len(out), "victim_details_excluded": hidden,
                                          "ai_used": summary is not None}), cid))
    return out
