import csv
import io

import pytest

from backend.app import db, importer
from backend.app.extract import by_pattern, extract


def found(text):
    return {(h.type, h.norm) for h in by_pattern(text) if h.role == "suspect"}


@pytest.mark.parametrize("text,expected", [
    ("I saw hxxps://quick-loan[.]xyz/apply and applied.", {("domain", "quick-loan.xyz"), ("url", "quick-loan.xyz/apply")}),
    ("They gave link www.bns-kyc.co.in, I opened it", {("domain", "bns-kyc.co.in")}),
    ("visit site goldtrade dot com", {("domain", "goldtrade.com")}),
    ("paid to rahul.k99@ybl by gpay", {("upi", "rahul.k99@ybl")}),
    ("mail from help@refund-desk.com", {("email", "help@refund-desk.com")}),
    ("whatsapp number +91 98765 43210 messaged me", {("phone", "9876543210"), ("whatsapp", "9876543210")}),
    ("join https://t.me/vip_profit now", {("telegram", "vip_profit"), ("social_url", "t.me/vip_profit")}),
    ("chat https://wa.me/919876501234", {("whatsapp", "9876501234")}),
    ("instagram id @cheap.phones_tn posted", {("instagram", "cheap.phones_tn")}),
    ("sent to account number 50100234567891 IFSC HDFC0001234", {("bank_account", "50100234567891"), ("ifsc", "HDFC0001234")}),
    ("USDT to TJRyWwFs9wTFGZg3JbrVriFbNfCug5tDeC", {("crypto", "TJRyWwFs9wTFGZg3JbrVriFbNfCug5tDeC")}),
    ("installed BankSupport.apk", {("apk", "banksupport.apk")}),
    ("இந்த இணையதளம் rummy-win.top மூலம் ஏமாற்றப்பட்டேன்", {("domain", "rummy-win.top")}),
])
def test_finds(text, expected):
    assert expected <= found(text)


@pytest.mark.parametrize("text", ["I lost all my money.Then he blocked me", "He said it.is urgent", "see report.pdf", "amount 25000 on 12.05.2026"])
def test_no_false_domains(text):
    assert not {t for t, _ in found(text)} & {"domain", "url", "ip"}


def test_email_and_upi_are_not_domains():
    assert not {t for t, _ in found("a@refund-desk.com and b@okaxis")} & {"domain"}


def test_victim_details_are_marked():
    got = found("My mobile number is 9840012345. He called from 9123456780.")
    assert ("phone", "9123456780") in got and ("phone", "9840012345") not in got


def test_suspect_columns():
    hits, _ = extract("He cheated me", {"Suspect Mobile": "9123456780", "Suspect UPI": "x.y@paytm"})
    assert {("phone", "9123456780"), ("upi", "x.y@paytm")} <= {(h.type, h.norm) for h in hits}


def test_import_csv_and_duplicates():
    buf = io.StringIO()
    w = csv.writer(buf)
    w.writerow(["NCRP daily report"])
    w.writerow(["Acknowledgement No", "Crime Additional Information", "Suspect Mobile", "Victim Mobile"])
    w.writerow(["T-1", "Cheated through bad-site.top", "9123456780", "9840012345"])
    r = importer.import_file("d.csv", buf.getvalue().encode(), "t")
    assert r["added"] == 1
    got = {x["norm"] for x in importer.process_complaint(r["complaints"][0])}
    assert {"bad-site.top", "9123456780"} <= got and "9840012345" not in got
    assert importer.import_file("d.csv", buf.getvalue().encode(), "t")["added"] == 0


def test_audit_chain_detects_edit():
    db.audit("a", "x"); db.audit("a", "y")
    assert db.verify_audit()["ok"]
    first = db.row("SELECT id FROM audit ORDER BY id")["id"]
    db.execute("UPDATE audit SET action='z' WHERE id=?", (first,))
    assert not db.verify_audit()["ok"]
    db.execute("DELETE FROM audit")
