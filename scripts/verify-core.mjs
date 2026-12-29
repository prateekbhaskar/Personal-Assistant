import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  buildCalendarTimeline,
  DEFAULT_SETTINGS,
  summarizeDays,
} from "../src/lib/calendar.ts";
import {
  extractTicketKey,
  normalizeCsvDate,
  parseDurationToMinutes,
} from "../src/lib/worklogs.ts";

// 1. Calendar timeline & summary
const timeline = buildCalendarTimeline(
  [
    {
      date: "2026-12-01",
      status: "WFO",
      note: "",
      early_checkout: 0,
      late_checkin: 0,
      credit_override: null,
      check_in: "09:30",
      check_out: "18:30",
      comp_off_source_date: "",
      updated_at: "",
    },
    {
      date: "2026-12-02",
      status: "Leave",
      note: "PTO",
      early_checkout: 0,
      late_checkin: 0,
      credit_override: null,
      check_in: "",
      check_out: "",
      comp_off_source_date: "",
      updated_at: "",
    },
  ],
  DEFAULT_SETTINGS,
  "2026-12-01",
  "2026-12-03"
);
assert.equal(timeline.length, 3);
const summary = summarizeDays("Dec", timeline);
assert.equal(summary.Leave, 1);
assert.ok(summary.WFO >= 1);

// 2. Worklog helpers
assert.equal(parseDurationToMinutes("1.5"), 90);
assert.equal(parseDurationToMinutes("1h 30m"), 90);
assert.equal(parseDurationToMinutes("45m"), 45);
assert.equal(extractTicketKey("https://acme.atlassian.net/browse/WP-412"), "WP-412");
assert.equal(extractTicketKey("WP-99"), "WP-99");
assert.equal(normalizeCsvDate("2026-12-25"), "2026-12-25");

// 3. Boot script & .env port check
const startScript = fs.readFileSync(
  path.resolve(process.cwd(), "scripts/start-next.mjs"),
  "utf8"
);
assert.ok(startScript.includes("FRONTEND_PORT"));
assert.ok(startScript.includes("process.env.PORT"));

console.log("All core verification tests passed!");
