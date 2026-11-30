import datetime
import json
import os
import sqlite3
import xml.etree.ElementTree as ET
import zipfile

XLSX_PATH = "/Users/prateekbhaskar/.gemini/antigravity/brain/61baf583-47e4-4fb5-a37e-66e111f5f06a/scratch/workdata.xlsx"
DB_PATH = os.path.join(os.getcwd(), "data", "assistant.db")

EXCEL_EPOCH = datetime.date(1899, 12, 30)


def serial_to_iso(serial_str: str) -> str:
    days = int(round(float(serial_str)))
    return (EXCEL_EPOCH + datetime.timedelta(days=days)).isoformat()


def is_month_end(iso: str) -> bool:
    d = datetime.date.fromisoformat(iso)
    return (d + datetime.timedelta(days=1)).month != d.month


def main():
    os.makedirs(os.path.dirname(DB_PATH), exist_ok=True)
    with zipfile.ZipFile(XLSX_PATH) as z:
        ns = {"m": "http://schemas.openxmlformats.org/spreadsheetml/2006/main"}
        shared = []
        if "xl/sharedStrings.xml" in z.namelist():
            ss = ET.fromstring(z.read("xl/sharedStrings.xml"))
            for si in ss.findall("m:si", ns):
                shared.append(
                    "".join(
                        t.text or ""
                        for t in si.iter(
                            "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}t"
                        )
                    )
                )

        root = ET.fromstring(z.read("xl/worksheets/sheet4.xml"))
        rows = []
        sprint_anchor = None
        first_balance_row = None

        for r in root.findall(".//m:row", ns):
            rn = int(r.attrib.get("r", 0))
            if rn <= 2:
                continue
            row_map = {}
            for c in r.findall("m:c", ns):
                ref = c.attrib.get("r", "")
                col = "".join(ch for ch in ref if ch.isalpha())
                t = c.attrib.get("t", "")
                v = c.find("m:v", ns)
                val = v.text if v is not None else ""
                if t == "s" and val.isdigit():
                    val = shared[int(val)]
                row_map[col] = val

            date_serial = row_map.get("B", "")
            status = row_map.get("C", "").strip()
            if not date_serial or not status:
                continue

            iso = serial_to_iso(date_serial)
            sprint_val = row_map.get("A", "").strip()
            if sprint_val and sprint_anchor is None:
                sprint_anchor = (iso, int(float(sprint_val)))

            credit_str = row_map.get("I", "")
            credit_val = float(credit_str) if credit_str != "" else 0.0

            balance_str = row_map.get("J", "")
            balance_val = float(balance_str) if balance_str != "" else None

            # Default rule in engine: 2 on month-end + 1 if CO+
            default_credit = (2.0 if is_month_end(iso) else 0.0) + (
                1.0 if status == "CO+" else 0.0
            )
            credit_override = (
                credit_val if abs(credit_val - default_credit) > 1e-6 else None
            )

            if first_balance_row is None and balance_val is not None:
                first_balance_row = (iso, status, credit_val, balance_val)

            rows.append((iso, status, credit_override))

    conn = sqlite3.connect(DB_PATH)
    conn.execute("PRAGMA journal_mode = WAL;")
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS calendar_entries (
            date TEXT PRIMARY KEY,
            status TEXT NOT NULL,
            note TEXT NOT NULL DEFAULT '',
            credit_override REAL,
            updated_at TEXT NOT NULL
        );
        """
    )
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS calendar_settings (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL
        );
        """
    )

    now = datetime.datetime.now(datetime.timezone.utc).isoformat()
    conn.executemany(
        """
        INSERT INTO calendar_entries (date, status, note, credit_override, updated_at)
        VALUES (?, ?, '', ?, ?)
        ON CONFLICT(date) DO UPDATE SET
            status = excluded.status,
            credit_override = excluded.credit_override,
            updated_at = excluded.updated_at
        """,
        [(d, s, co, now) for d, s, co in rows],
    )

    settings = {
        "sprintAnchorDate": sprint_anchor[0] if sprint_anchor else "2024-10-08",
        "sprintAnchorNumber": sprint_anchor[1] if sprint_anchor else 94,
        "sprintLengthDays": 14,
        "monthlyLeaveCredit": 2,
        "openingBalance": 14.25,
        "defaultWeekdayStatus": "WFO",
        "wfoTargetPercent": 50,
    }
    conn.execute(
        """
        INSERT INTO calendar_settings (key, value)
        VALUES ('config', ?)
        ON CONFLICT(key) DO UPDATE SET value = excluded.value
        """,
        (json.dumps(settings),),
    )
    conn.commit()
    conn.close()
    print(f"Imported {len(rows)} calendar entries. Sprint anchor: {sprint_anchor}")


if __name__ == "__main__":
    main()
