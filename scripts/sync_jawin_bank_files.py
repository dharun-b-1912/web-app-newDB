"""
Jawin Technocrafts — CUB Bank Transfer CSV <-> TXT Sync & Validator
=================================================================
Usage:
  1. CSV -> TXT (default, after editing Jawin_Technocrafts_Nov_2026_Bank_Transfer.csv):
       python scripts/sync_jawin_bank_files.py
  2. Excel -> CSV -> TXT (after editing Salary Advance in Jawin_Technocrafts_Nov_2026_Payroll_Workbook.xlsx):
       python scripts/sync_jawin_bank_files.py --from-excel
"""

import argparse
import csv
import datetime
import os
import re
import sys
import openpyxl

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
EXCEL_PATH = os.path.join(BASE_DIR, "Jawin_Technocrafts_Nov_2026_Payroll_Workbook.xlsx")
CSV_PATH = os.path.join(BASE_DIR, "Jawin_Technocrafts_Nov_2026_Bank_Transfer.csv")
TXT_PATH = os.path.join(BASE_DIR, "Jawin_Technocrafts_Nov_2026_Bank_Transfer.txt")

DEBIT_ACCOUNT = "512020010034741"
COMPANY_NAME = "JAWIN TECHNOCRAFTS"
BATCH_SEQ = "000001"
DEFAULT_BRANCH = "COIMBATORE"

# Verified bank details from Supabase `employee_bank_details` (JTC-002..JTC-012, JTC-052)
VERIFIED_BANKS = {
    "JTC-002": ("M.JEEVA", "State Bank of India", "41766330953", "SBIN0000968"),
    "JTC-003": ("P.THANUSH KODI", "City Union Bank", "500101011605575", "CIUB0000325"),
    "JTC-004": ("JEYASURIYA.P", "State Bank of India", "34877896743", "SBIN0000258"),
    "JTC-005": ("SRIRAM.G", "HDFC Bank", "50100539762220", "HDFC0001068"),
    "JTC-006": ("RANJITHA", "IDBI Bank", "1097104000059580", "IBKL0001097"),
    "JTC-007": ("GOWTHAM.C", "Indian Bank", "6092237495", "IDIB000K173"),
    "JTC-008": ("KANAGARAJU.M", "Canara Bank", "6039101000392", "CNRB0006039"),
    "JTC-009": ("SUNIL BERDINENT.G", "Indian Bank", "7837788523", "IDIB000D105"),
    "JTC-010": ("KRIRUBAKARAN", "Indian Overseas Bank", "343001000000937", "IOBA0003430"),
    "JTC-011": ("PRAVEEN KUMAR.C", "Indian Overseas Bank", "343001000000922", "IOBA0003430"),
    "JTC-012": ("DHANUSH KUMAR", "State Bank of India", "38604179729", "SBIN0007230"),
    "JTC-013": ("M.ARAVINDH", "", "", ""),
    "JTC-052": ("JEYAMARY.C", "INDIAN BANK", "6970486795", "IDIB000K018"),
}

CSV_HEADERS = [
    "Emp Code",
    "Beneficiary Name",
    "Bank Name",
    "Beneficiary Account No",
    "IFSC Code",
    "Account Type Code",
    "Payment Mode",
    "Amount",
    "Branch / Location",
    "Status",
    "Remarks",
]

IFSC_RE = re.compile(r"^[A-Z]{4}0[A-Z0-9]{6}$")


def clean_cub_text(val: str) -> str:
    cleaned = re.sub(r'[~|\r\n,$%&"]+', " ", str(val or ""))
    return re.sub(r"\s+", " ", cleaned).strip().upper()


def read_net_pay_from_excel() -> list[dict]:
    if not os.path.exists(EXCEL_PATH):
        raise FileNotFoundError(f"Excel workbook not found: {EXCEL_PATH}")
    wb = openpyxl.load_workbook(EXCEL_PATH, data_only=False)
    ws = wb["1_Payroll_Summary"]
    rows = []
    for r in range(8, 21):
        code = str(ws.cell(r, 1).value or "").strip()
        if not code or code == "TOTAL":
            continue
        emp_name = str(ws.cell(r, 2).value or "").strip()
        tot_gross = int(round(float(ws.cell(r, 15).value or 0)))
        pf_ee = int(round(float(ws.cell(r, 16).value or 0)))
        esi_ee = int(round(float(ws.cell(r, 17).value or 0)))
        adv = int(round(float(ws.cell(r, 18).value or 0)))
        net_pay = tot_gross - pf_ee - esi_ee - adv

        holder, bank_name, acc_no, ifsc = VERIFIED_BANKS.get(code, (emp_name, "", "", ""))
        is_ready = bool(acc_no and ifsc)
        pay_mode = "IFT" if ifsc.startswith("CIUB") else ("NEFT" if ifsc else "")
        rows.append({
            "Emp Code": code,
            "Beneficiary Name": holder or emp_name,
            "Bank Name": bank_name,
            "Beneficiary Account No": acc_no,
            "IFSC Code": ifsc,
            "Account Type Code": "10",
            "Payment Mode": pay_mode,
            "Amount": str(net_pay),
            "Branch / Location": DEFAULT_BRANCH,
            "Status": "READY" if is_ready else "HOLD_MISSING_BANK",
            "Remarks": f"Adv: Rs.{adv}" if adv > 0 else ("Missing Bank/IFSC in Master" if not is_ready else "Nov 2026 Salary"),
        })
    return rows


def write_csv(rows: list[dict]) -> None:
    with open(CSV_PATH, "w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=CSV_HEADERS)
        writer.writeheader()
        for r in rows:
            writer.writerow({k: r.get(k, "") for k in CSV_HEADERS})


def read_csv_rows() -> list[dict]:
    if not os.path.exists(CSV_PATH):
        raise FileNotFoundError(f"CSV file not found: {CSV_PATH}")
    with open(CSV_PATH, "r", newline="", encoding="utf-8-sig") as f:
        reader = csv.DictReader(f)
        return [dict(r) for r in reader if any(str(v or "").strip() for v in r.values())]


def validate_and_build_txt(rows: list[dict]) -> tuple[str, list[dict], list[dict], list[str]]:
    errors = []
    ready_rows = []
    held_rows = []

    for idx, r in enumerate(rows, start=2):
        code = str(r.get("Emp Code") or "").strip()
        status = str(r.get("Status") or "READY").strip().upper()
        acc = re.sub(r"\s+", "", str(r.get("Beneficiary Account No") or ""))
        ifsc = re.sub(r"[^A-Z0-9]", "", str(r.get("IFSC Code") or "").upper())
        name = clean_cub_text(r.get("Beneficiary Name") or "")
        branch = clean_cub_text(r.get("Branch / Location") or DEFAULT_BRANCH)
        acct_type = str(r.get("Account Type Code") or "10").strip() or "10"

        if status.startswith("HOLD") and (not acc or not ifsc):
            held_rows.append(r)
            continue

        # Validate READY rows strictly
        if not acc or not acc.isdigit():
            errors.append(f"Row {idx} ({code}): Invalid or missing Account No '{acc}'")
        if not IFSC_RE.match(ifsc):
            errors.append(f"Row {idx} ({code}): Invalid IFSC Code '{ifsc}'")
        if not name:
            errors.append(f"Row {idx} ({code}): Missing Beneficiary Name")

        try:
            amt = int(round(float(str(r.get("Amount") or "0").replace(",", ""))))
            if amt <= 0:
                errors.append(f"Row {idx} ({code}): Amount must be > 0 (got {amt})")
        except ValueError:
            amt = 0
            errors.append(f"Row {idx} ({code}): Non-numeric Amount '{r.get('Amount')}'")

        ready_rows.append({
            "code": code,
            "ifsc": ifsc,
            "acc": acc,
            "acct_type": acct_type,
            "amt": amt,
            "name": name,
            "branch": branch,
        })

    if errors:
        return "", ready_rows, held_rows, errors

    total_amt = sum(x["amt"] for x in ready_rows)
    date_str = datetime.date.today().strftime("%d%m%Y")
    header_line = f"{DEBIT_ACCOUNT}~29~{date_str}~{BATCH_SEQ}~{total_amt}~{COMPANY_NAME}~BULK SALARY~1~"
    detail_lines = [
        f"{x['ifsc']}~{x['acc']}~{x['acct_type']}~{x['amt']}~{x['name']}~{x['branch']}~2~"
        for x in ready_rows
    ]
    txt_content = "\n".join([header_line] + detail_lines) + "\n"
    return txt_content, ready_rows, held_rows, []


def main():
    parser = argparse.ArgumentParser(description="Sync Jawin Bank CSV and CUB Bulk TXT cleanly.")
    parser.add_argument("--from-excel", action="store_true", help="Refresh CSV amounts from Excel Workbook first.")
    args = parser.parse_args()

    if args.from_excel or not os.path.exists(CSV_PATH):
        rows = read_net_pay_from_excel()
        write_csv(rows)
        print(f"CSV_UPDATED {CSV_PATH} ({len(rows)} rows)")
    else:
        rows = read_csv_rows()

    txt_content, ready_rows, held_rows, errors = validate_and_build_txt(rows)
    if errors:
        print("VALIDATION_FAILED:")
        for e in errors:
            print(" -", e)
        sys.exit(1)

    with open(TXT_PATH, "w", encoding="utf-8", newline="\n") as f:
        f.write(txt_content)

    total_amt = sum(x["amt"] for x in ready_rows)
    print(f"TXT_OK {TXT_PATH} | Ready: {len(ready_rows)} | Total: Rs. {total_amt:,} | Held (Missing Bank): {len(held_rows)}")
    for h in held_rows:
        print(f"  HELD: {h.get('Emp Code')} ({h.get('Beneficiary Name')}) - Rs. {h.get('Amount')} -> {h.get('Remarks')}")


if __name__ == "__main__":
    main()
