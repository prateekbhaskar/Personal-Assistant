import datetime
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


def read_sheet_rows(z: zipfile.ZipFile, xml_name: str, shared: list[str]):
    ns = {"m": "http://schemas.openxmlformats.org/spreadsheetml/2006/main"}
    root = ET.fromstring(z.read(xml_name))
    rows = []
    for r in root.findall(".//m:row", ns):
        rn = int(r.attrib.get("r", 0))
        if rn <= 2:
            continue
        rm = {}
        for c in r.findall("m:c", ns):
            ref = c.attrib.get("r", "")
            col = "".join(ch for ch in ref if ch.isalpha())
            t = c.attrib.get("t", "")
            v = c.find("m:v", ns)
            val = v.text if v is not None else ""
            if t == "s" and val.isdigit():
                val = shared[int(val)]
            rm[col] = val
        if rm:
            rows.append(rm)
    return rows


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

        daily_rows = read_sheet_rows(z, "xl/worksheets/sheet3.xml", shared)
        worklog_rows = read_sheet_rows(z, "xl/worksheets/sheet2.xml", shared)

    conn = sqlite3.connect(DB_PATH)
    conn.execute("PRAGMA journal_mode = WAL;")
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS daily_worklog_entries (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            date TEXT NOT NULL,
            task TEXT NOT NULL,
            status TEXT NOT NULL DEFAULT 'Todo',
            ticket TEXT NOT NULL DEFAULT '',
            comment TEXT NOT NULL DEFAULT '',
            promoted_worklog_id INTEGER,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        );
        """
    )
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS worklog_entries (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            date TEXT NOT NULL,
            type TEXT NOT NULL DEFAULT 'Ticket',
            partner TEXT NOT NULL DEFAULT '',
            remarks TEXT NOT NULL DEFAULT '',
            minutes INTEGER NOT NULL DEFAULT 0,
            link TEXT NOT NULL DEFAULT '',
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        );
        """
    )

    # Avoid duplicate re-imports if already seeded
    existing_daily = conn.execute(
        "SELECT COUNT(*) FROM daily_worklog_entries"
    ).fetchone()[0]
    existing_wl = conn.execute(
        "SELECT COUNT(*) FROM worklog_entries"
    ).fetchone()[0]

    now = datetime.datetime.now(datetime.timezone.utc).isoformat()
    imported_daily = 0
    imported_wl = 0

    if existing_daily == 0:
        for rm in daily_rows:
            date_s = rm.get("A", "").strip()
            task = rm.get("C", "").strip()
            if not date_s or not task:
                continue
            iso = serial_to_iso(date_s)
            raw_status = rm.get("D", "").strip()
            status = raw_status if raw_status else "Todo"
            ticket = rm.get("E", "").strip()
            comment = rm.get("F", "").strip()
            conn.execute(
                """
                INSERT INTO daily_worklog_entries
                    (date, task, status, ticket, comment, promoted_worklog_id, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, NULL, ?, ?)
                """,
                (iso, task, status, ticket, comment, now, now),
            )
            imported_daily += 1

    if existing_wl == 0:
        for rm in worklog_rows:
            date_s = rm.get("A", "").strip()
            if not date_s:
                continue
            iso = serial_to_iso(date_s)
            wtype = rm.get("C", "").strip()
            partner = rm.get("E", "").strip()
            remarks = rm.get("F", "").strip()
            time_s = rm.get("G", "").strip()
            link = rm.get("H", "").strip()
            if not (wtype or partner or remarks or time_s or link):
                continue
            minutes = int(round(float(time_s) * 1440)) if time_s else 0
            conn.execute(
                """
                INSERT INTO worklog_entries
                    (date, type, partner, remarks, minutes, link, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (iso, wtype or "Adhoc", partner, remarks, minutes, link, now, now),
            )
            imported_wl += 1

    conn.commit()
    conn.close()
    print(
        f"Imported {imported_daily} daily worklog rows (existing: {existing_daily}) "
        f"and {imported_wl} cumulative worklog rows (existing: {existing_wl})."
    )


if __name__ == "__main__":
    main()
