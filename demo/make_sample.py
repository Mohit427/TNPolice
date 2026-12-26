"""Writes ncrp_sample.xlsx, a made-up daily complaint file. Names, numbers and websites are invented."""
from datetime import date, timedelta
from pathlib import Path

import openpyxl
from openpyxl.styles import Font

HEAD = ["Acknowledgement No", "Complaint Date", "Category", "Sub Category", "District", "Amount Lost", "Crime Additional Information", "Suspect Name", "Suspect Mobile", "Suspect UPI/Account", "Suspect Website/ID"]
FIN, OTH = "Online Financial Fraud", "Other Cyber Crime"
ROWS = [
    (FIN, "Internet Banking Related Fraud", "Chennai", 48500, "I got an SMS that my Nila National Bank account will be blocked. I opened hxxp://nilabank[.]test and it asked for my debit card number and OTP. After that Rs 48,500 was debited from my account number 602200114477889. The caller used 9000011122.", "", "9000011122", "", ""),
    (FIN, "Investment Fraud", "Coimbatore", 250000, "A Telegram group @growfast_vip promised daily 5% profit. They told me to register on www.growfast-invest.test and deposit. I paid Rs 2,50,000 to ravi.trades77@ybl. Now withdrawal is blocked. WhatsApp number 9000022233.", "Ravi K", "9000022233", "ravi.trades77@ybl", "growfast-invest.test"),
    (FIN, "Investment Fraud", "Madurai", 120000, "I saw an Instagram ad by @growfast.capital and invested through http://growfast-invest.example/ . Same UPI ravi.trades77@ybl was given in the deposit page. My number is 9000077788. They are not returning my money.", "", "", "ravi.trades77@ybl", ""),
    (OTH, "Fake Website", "Salem", 1499, "Website pm-solar-yojana.test says it is Government of India solar subsidy. I gave Aadhaar and paid registration fee 1499 by scanning the QR. No subsidy received and nobody replies.", "", "", "", "http://pm-solar-yojana.test/"),
    (FIN, "Loan Fraud", "Tiruchirappalli", 2999, "Applied for personal loan at https://quickrupee-loan[.]test/apply. They asked processing fee Rs 2999 to account number 402100998877665 IFSC UTIB0009999. After paying they ask again for GST charge.", "Suresh Babu M", "9000033344", "402100998877665", ""),
    (FIN, "E-Commerce Fraud", "Vellore", 4999, "Ordered mobile phone from megadeal-bazaar.test after seeing Facebook page MegaDeal Festival Offers. Paid by card in http://paysecure-gw.test/checkout page. No delivery, customer care 9000044455 switched off.", "", "9000044455", "", "megadeal-bazaar.test"),
    (FIN, "Cryptocurrency Fraud", "Chennai", 310000, "One lady in Telegram asked me to send USDT to wallet TXk4pQ9vWc7mRb2nLs8dHf3jYa6uZe5gNt shown in site usdt-doubler.test. I sent 3,500 USDT and it never came back.", "", "", "TXk4pQ9vWc7mRb2nLs8dHf3jYa6uZe5gNt", ""),
    (OTH, "Online Gambling", "Erode", 76000, "என் மகன் royal-rummy365.test என்ற இணையதளத்தில் ரம்மி விளையாடி பணம் இழந்தான். UPI royal365.pay@ybl மூலம் பணம் அனுப்பப்பட்டது. தயவு செய்து நடவடிக்கை எடுக்கவும்.", "", "", "royal365.pay@ybl", ""),
    (FIN, "Job Fraud", "Tirunelveli", 950, "Work from home data entry job from easyjobs-wfh.test. HR sent message in WhatsApp 9000055566 and asked to buy Google Play gift card of 950 and send the code. Then blocked me.", "HR Priya", "9000055566", "", "easyjobs-wfh.test"),
    (FIN, "Lottery Fraud", "Thanjavur", 15000, "Got a call that I won 25 lakh lottery. They sent link vip-lottery.test to check my name and asked to pay tax 15000 to lucky.cashier8@okicici.", "", "9000066677", "lucky.cashier8@okicici", "vip-lottery.test"),
    (OTH, "Fake Website", "Kanchipuram", 8200, "Booked flight tickets on cheap-tickets.test in last month. Paid 8200 by UPI. Now the website is not opening and mail to help@cheap-tickets.test is bouncing.", "", "", "", "cheap-tickets.test"),
    (FIN, "E-Commerce Fraud", "Dindigul", 749, "Bought two books from greenleaf-books.example and delivery is late by 6 days. Phone is not picked up. I think it may be fraud, please check.", "", "", "", "greenleaf-books.example"),
    (FIN, "Investment Fraud", "Chennai", 500000, "Friend added me to WhatsApp group of GrowFast Capital. Website growfast-invest.test showed profit of 9 lakh. I transferred 5 lakh in four transactions to ravi.trades77@ybl and quickpay.desk@paytm. UTR 612345678901.", "", "9000022233", "quickpay.desk@paytm", ""),
    (OTH, "Fake Profile", "Cuddalore", None, "Someone made a fake profile with my photos and is asking my friends for money. Please help me to remove it.", "", "", "", ""),
]


def main() -> None:
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Daily report"
    ws.append(["Daily complaint report (made-up sample data for demonstration)"])
    ws.append([])
    ws.append(HEAD)
    for i, r in enumerate(ROWS):
        ws.append([f"32912260{101 + i:05d}", (date(2026, 12, 26) - timedelta(days=i % 3)).isoformat(), *r])
    for c in ws[3]:
        c.font = Font(bold=True)
    ws["A1"].font = Font(bold=True, size=13)
    ws.column_dimensions["G"].width = 90
    for col in "ABCDEHIJK":
        ws.column_dimensions[col].width = 22
    wb.save(Path(__file__).with_name("ncrp_sample.xlsx"))


if __name__ == "__main__":
    main()
