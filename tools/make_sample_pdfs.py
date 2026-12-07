"""Generate synthetic sample credit reports (PDF) for the CreditAssist AI demo.
All names, numbers and IDs are made up.

    python tools/make_sample_pdfs.py
"""
from pathlib import Path

from reportlab.lib.pagesizes import A4
from reportlab.pdfgen import canvas

OUT = Path(__file__).resolve().parents[1] / "samples"
OUT.mkdir(exist_ok=True)

REPORTS = {
    "priya-menon": {
        "name": "Priya Menon", "pan": "ABCPM1234K", "phone": "9876500011", "city": "Bengaluru", "score": 742,
        "accounts": [
            ("HDFC Bank", "Credit Card", "XX4421", 200000, 52000, "14/03/2019", "Active", "000 000 030 000 000 000 000 000 000 000 000 000"),
            ("SBI", "Home Loan", "XX7810", 4500000, 3120000, "02/08/2020", "Active", "000 000 000 000 000 000 000 000 000 000 000 000"),
            ("ICICI Bank", "Personal Loan", "XX5532", 300000, 45000, "11/01/2022", "Closed", "000 000 000 000 000 000 000 000 000 000 000 000"),
        ],
        "enquiries": [("12-10-2026", "Axis Bank", "Credit Card"), ("02-07-2026", "HDFC Bank", "Auto Loan")],
    },
    "rahul-verma": {
        "name": "Rahul Verma", "pan": "BXRPV5678L", "phone": "9988776655", "city": "Pune", "score": 611,
        "accounts": [
            ("Axis Bank", "Credit Card", "XX1180", 150000, 141000, "21/06/2018", "Active", "060 030 030 000 000 030 000 000 000 000 000 000"),
            ("Bajaj Finance", "Personal Loan", "XX9021", 500000, 410000, "05/02/2024", "Active", "090 060 030 000 000 000 000 000 000 000 000 000"),
            ("Kotak", "Credit Card", "XX3307", 100000, 98000, "17/09/2021", "Active", "030 000 000 000 000 000 000 000 000 000 000 000"),
            ("HDFC Bank", "Auto Loan", "XX6612", 800000, 120000, "10/10/2017", "Settled", "000 000 000 000 000 000 000 000 000 000 000 000"),
        ],
        "enquiries": [("25-11-2026", "ICICI Bank", "Personal Loan"), ("14-11-2026", "SBI", "Credit Card"),
                      ("30-10-2026", "Kotak", "Personal Loan"), ("19-09-2026", "Bajaj Finance", "Consumer Loan"),
                      ("02-08-2026", "Axis Bank", "Credit Card")],
    },
    "neha-kapoor": {
        "name": "Neha Kapoor", "pan": "CNKPK2468M", "phone": "9123456780", "city": "Mumbai", "score": 705,
        "accounts": [
            ("ICICI Bank", "Credit Card", "XX2290", 250000, 60000, "08/04/2020", "Active", "000 000 000 000 000 000 000 000 000 000 000 000"),
            ("ICICI Bank", "Credit Card", "XX2290", 250000, 60000, "08/04/2020", "Active", "000 000 000 000 000 000 000 000 000 000 000 000"),
            ("SBI", "Auto Loan", "XX4471", 600000, 655000, "15/12/2023", "Active", "000 000 000 000 000 000 000 000 000 000 000 000"),
            ("Kotak", "Personal Loan", "XX8803", 200000, 0, "20/05/2027", "Active", "000 000 000 000 000 000 000 000 000 000 000 000"),
        ],
        "enquiries": [("03-11-2026", "HDFC Bank", "Home Loan")],
        "total_override": 900000,
    },
}


def money(v):
    return f"Rs. {v:,}"


def make(slug, r):
    c = canvas.Canvas(str(OUT / f"{slug}.pdf"), pagesize=A4)
    w, h = A4
    y = h - 50

    def line(text, size=10, bold=False, gap=15):
        nonlocal y
        if y < 60:
            c.showPage()
            y = h - 50
        c.setFont("Helvetica-Bold" if bold else "Helvetica", size)
        c.drawString(50, y, text)
        y -= gap

    line("CONSUMER CREDIT INFORMATION REPORT", 14, True, 20)
    line("SAMPLE - SYNTHETIC DATA FOR DEMO ONLY", 8, False, 18)
    line("Report Date: 01-12-2026")
    line(f"Name: {r['name']}")
    line(f"PAN: {r['pan']}")
    line(f"Phone: {r['phone']}")
    line(f"Address: 12, MG Road, {r['city']}")
    line(f"Credit Score: {r['score']}", gap=24)
    line("ACCOUNT DETAILS", 12, True, 18)
    for i, (lender, typ, acno, lim, bal, opened, status, dpd) in enumerate(r["accounts"], 1):
        label = "Credit Limit" if typ == "Credit Card" else "Sanctioned Amount"
        line(f"--- Account {i} ---", bold=True)
        line(f"Member: {lender} | Type: {typ} | A/c: {acno}")
        line(f"{label}: {money(lim)}")
        line(f"Current Balance: {money(bal)}")
        line(f"Date Opened: {opened}")
        line(f"Status: {status}")
        line(f"Payment History (DPD, latest first): {dpd}", gap=20)
    line("ENQUIRIES", 12, True, 18)
    for d, lender, typ in r["enquiries"]:
        line(f"{d}  {lender}  {typ}")
    y -= 10
    total = r.get("total_override", sum(a[4] for a in r["accounts"]))
    line(f"Total Accounts: {len(r['accounts'])}")
    line(f"Total Current Balance: {money(total)}")
    c.save()


for slug, r in REPORTS.items():
    make(slug, r)
print("done")
