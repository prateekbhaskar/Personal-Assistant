# Product Requirements Document (PRD): Personal & Team Attendance, Leave, and Worklog Platform

**Document Status:** Draft  
**Last Updated:** 2026-12-09  
**Target Workspace:** Personal Assistant (Next.js App Router + LibSQL/Turso)

---

## 1. Executive Summary & Vision

The **Personal Assistant** application currently provides individual users with an Attendance & Leave Calendar, `CO+`/`CO-` tracking, Daily & Cumulative Worklogs, Jira Worklog Sync, Google Calendar Sync, Timesheet Audit, Daily Scratchpad, Recurring Tasks, and an Activity Log.

This PRD defines the evolution of the application from a single-user productivity tool into a **multi-organization, department-aware, role-governed platform** — while preserving full autonomy for standalone/personal users who choose not to join an organization.

---

## 2. Core Infrastructure & Boot Configuration

### 2.1 Environment-Configured Ports
- **Requirement:** Frontend and backend boot ports must be read from `.env` rather than hardcoded.
- **Details:**
  - Read `PORT` (and `APP_URL` / `NEXT_PUBLIC_APP_URL`) from `.env` for Next.js `dev` and `start` scripts (defaulting to `3000` only if unset).
  - Support optional `FRONTEND_PORT` / `BACKEND_PORT` separation if the backend API is decoupled in the future.
  - Eliminate hardcoded `http://localhost:3000` strings in UI hints and OAuth callback instructions by deriving the base URL from environment configuration.

---

## 3. Phase 1 — Core Foundation (Org Hierarchy, Rules, Admin, Permissions & Onboarding)

### 3.1 Multi-Level Rule Inheritance (Organization → Department → Individual)
- **Hierarchy:**
  1. **System Defaults** (baseline fallback)
  2. **Organization Rules** (set by Super Admin / Org Admin)
  3. **Department Overrides** (set by Org Admin / Department Manager)
  4. **Individual Overrides** (user-customized settings, where not locked by Org/Dept)
- **Policy Locking:** Admins can mark specific fields (e.g., `paymentCycleStartDay`, `wfoTargetPercent`, `officeHoursLimit`, `allowedLeavesPerCycle`) as **Locked** (read-only for members) or **Flexible** (user-overridable).
- **Blank / Standalone Mode:** Users may leave Organization and Department blank at onboarding and operate purely on personal settings.

### 3.2 First-Time User Onboarding Wizard
- **Trigger:** Detected automatically on first login when `onboardingCompleted === false` (existing users with saved settings are grandfathered in).
- **Restore Shortcut:** Prominent **"Restore from Backup (`.json`)"** button on Step 1 so returning users can skip manual setup.
- **Wizard Steps:**
  1. **Organization & Department (Optional):** Select an Organization and Department (or auto-matched via email domain / invite code), or choose **"Keep Blank / Personal Mode"**.
  2. **Leave & Cycle Basics:** `openingBalance`, `monthlyLeaveCredit`, `maxLeaveCarryForward`, `paymentCycleStartDay`, `annualCycleStartMonth`, `defaultWeekdayStatus`.
  3. **Attendance Rules & Sprint Anchor:** `wfoTargetPercent`, cycle quotas (`WFH`, `Leave`, `EC`, `LC`), `officeHoursLimit`, `lateCheckinTime`, `earlyCheckoutMinHours`, `requiredHoursByStatus`, and Sprint Anchor (`sprintAnchorDate`, `sprintAnchorNumber`, `sprintLengthDays`).
  4. **Optional Integrations (Skippable):** Jira credentials and Google Calendar sync.

### 3.3 Deferred Org/Dept Selection & Side-by-Side Comparison Screen
- **Requirement:** A user who left Organization/Department blank at boot (or switches Org/Dept later) can select an Organization and Department at any time from Settings/Profile.
- **Comparison Screen:** Before applying any Org/Dept configuration, display a **side-by-side comparison modal**:
  - Columns: `Setting Name` | `Your Current Value` | `Selected Org/Dept Value` | `Lock Status`
  - Highlight all differing values.
  - User choices: **"Apply Org/Dept Config"** (respecting locked rules and optionally preserving personal opening balance) or **"Keep My Current Settings"** (for non-locked fields).

### 3.4 Organization Hierarchy, Roles & Granular Action Permissions
- **Roles:**
  - `Super Admin`: Global access across all organizations, departments, users, and system settings.
  - `Org Admin`: Full management within their assigned Organization(s), its Departments, and its Users.
  - `Department Manager`: Manage users, approvals, rules, and rollups within their assigned Department(s).
  - `Member`: Standard user operating within allowed role/user action permissions.
- **Role-Based Action Matrix:** Define discrete action keys enforced in both **UI** (hide/disable buttons) and **API** (server-side authorization):
  - `attendance.edit`, `attendance.bulk_edit`, `attendance.clear`
  - `worklog.create`, `worklog.edit`, `worklog.delete`, `worklog.import_csv`, `worklog.export_csv`
  - `jira.push_worklog`, `jira.create_issue`, `jira.sync`
  - `gcal.sync`, `gcal.pull`
  - `backup.export`, `backup.restore`
  - `admin.manage_org`, `admin.manage_dept`, `admin.manage_users`, `admin.manage_permissions`
- **Per-User Action Overrides (Allow / Revoke):**
  - Admins can explicitly set any action to **`Inherit (Role Default)`**, **`Allow`**, or **`Revoke`** for any individual user.
  - Effective permission = User Override (if set) → Role Default.

### 3.5 Admin Dashboard (`/admin`)
- **All-User Directory:** Admin can view every registered user across all organizations and departments (including unassigned users), filter by Org/Dept/Role/Onboarding status, and see last login.
- **Org & Department Management:** Create/edit Organizations and Departments, assign users, set roles, and manage per-user action overrides.
- **Org & Department Rule Templates & Holidays:** Configure rule templates and shared Holiday calendars at both Organization and Department levels.
- **System & Sync Overview:** Privacy-safe health view of active Jira/Google Calendar connections, sync errors, and workspace counts (without exposing private user notes or API tokens).
- **Governance Audit Log & Permission Preview:** Immutable log of all Admin changes (role updates, action Allow/Revoke, org/dept rule changes) plus a read-only **"Preview Permissions as User"** inspector.

---

## 4. Phase 2 — Team Workflows, Approvals & Compliance

### 4.1 Leave, WFH & Comp-Off Approval Workflow
- Members submit `Leave`, `WFH`, `HD`, or `CO-` requests (with optional reason/notes).
- **Department Managers** / **Org Admins** review pending requests in an **Approvals Queue** (Approve / Reject with comment).
- **Multi-Level Escalation:** Configurable thresholds (e.g., leaves > `N` consecutive days or exceeding cycle quota auto-escalate from Department Manager to Org Admin).

### 4.2 Acting Manager / Approval Delegation
- Managers on leave (or Admins) can delegate approval permissions to an acting user for a specific start–end date range, automatically reverting on expiry.

### 4.3 Team Availability Board ("Who's In Today") & `.ics` Feed
- Department/Org daily & weekly grid showing who is `WFO`, `WFH`, `On Leave`, or on `Holiday`.
- Subscribable **`.ics` calendar feed URL** per Organization/Department for Google Calendar, Outlook, and Apple Calendar.

### 4.4 Office Capacity & WFO Seat Planner
- Departments can configure a daily office seat cap, display live `WFO` occupancy (`18/25 seats`), and warn on peak days.

### 4.5 Policy Update Notifications (With Comparison)
- When an Admin updates Org/Dept rules or holidays, affected users receive a banner: **"Org policy updated — Review & Compare"**, opening the side-by-side comparison modal.

### 4.6 Cycle Lock / Freeze & Payroll HR Export
- Admins can **Lock/Freeze** closed payment cycles to prevent retroactive edits.
- One-click **Org / Department Payroll CSV Export** summarizing WFO, WFH, Leaves, HD, `CO+`/`CO-`, EC/LC counts, and excess/unpaid days per employee.

### 4.7 Domain Auto-Join & Department Invite Codes
- Auto-suggest/assign Organization based on verified email domain (e.g., `@company.com`).
- Generate shareable **Invite Links / Codes** pre-bound to an Organization, Department, and default Role.

### 4.8 Department Effort & Timesheet Rollup (Manager View)
- Aggregated hours by Jira ticket/project, unlogged gaps, and Jira sync status across the department (keeping personal Scratchpad notes private).

---

## 5. Phase 3 — Integrations, Automation & Smart Helpers

### 5.1 Google Calendar & Meeting Auto-Import
- **Meetings → Draft Worklogs:** Import today's Google Calendar events (title + duration) as 1-click draft entries in Daily Worklog.
- **Calendar-to-Attendance Suggestions:** Detect keywords (`OOO`, `PTO`, `Vacation`, `On-site`) and suggest matching attendance statuses.

### 5.2 GitHub / GitLab PR & Commit Auto-Suggestions
- Pull daily commits and PRs (extracting Jira keys from branch names/titles) as 1-click **"Add to Daily Worklog"** suggestions.

### 5.3 Slack / Microsoft Teams Integration
- **Status Auto-Sync:** Update Slack/Teams status automatically on Check-In (`In Office`, `Working Remotely`, `Out of Office`).
- **Slash Commands:** `/checkin`, `/checkout`, and `/log 1h PROJ-123` via user/org API tokens.

### 5.4 Biometric / Badge Punch Import & Dry-Run CSV Preview
- Import door-access/biometric punch CSVs to populate `Check-In` / `Check-Out` times.
- **Dry-Run Preview:** All CSV imports (Attendance, Worklogs, Holidays, Users) display a validation table (new rows, duplicates, errors) before committing.

### 5.5 Outbound Webhooks & Scheduled Reports
- Signed Org-level webhooks (`attendance.updated`, `leave.requested`, `cycle.closed`, `jira.synced`) for n8n/Zapier/bots.
- Scheduled weekly or cycle-close PDF/CSV reports emailed or posted to Slack/Teams for Managers/HR.

### 5.6 Multi-Provider Auth (SSO)
- Add **Microsoft Entra ID (Office 365)**, **GitHub**, and **Email Magic Link** login alongside Google OAuth.

---

## 6. Phase 4 — Extended HR Policies, Billing & Productivity

### 6.1 Custom Leave Types & Optional/Restricted Holidays (RH)
- Define separate leave buckets per Org/Dept (e.g., **Casual**, **Sick**, **Earned**, **Maternity/Paternity**) with independent annual quotas and carry-forward caps.
- Support **Optional / Restricted Holidays** with a yearly claimable quota (e.g., pick 2 of 8).

### 6.2 Shift / Flex-Time Profiles, Overtime & Tenure Rules
- Per-department shift timings (`lateCheckinTime`, grace minutes, `officeHoursLimit`) and weekly/cycle **overtime/deficit** balance.
- Tenure / employment-type profiles (**Full-Time**, **Probation**, **Intern/Contractor**) with tailored leave accrual rules.

### 6.3 Smart `CO+` Expiry, Guardrails & On-Call Auto-Credit
- Countdown badges for expiring `CO+` credits (`compOffValidityDays`) and a guardrail warning when marking `Leave` while an unused `CO+` is available.
- Working/logging hours on a `WO` or `Holiday` prompts a 1-click **"Request `CO+` Credit"** to the Department Manager.

### 6.4 WFO / WFH Stipend & Allowance Calculator
- Auto-calculate cycle allowances from actual attendance (`WFO days × commute/meal rate`, monthly `WFH internet stipend`) and export a reimbursement CSV/PDF.

### 6.5 Leave Handover, Recovery Prompts & Blocker Radar
- **Leave Handover Note:** Prompt for active tickets and backup contact when marking 2+ consecutive `Leave` days.
- **Forgot-to-Check-Out Prompt:** Banner on next login if yesterday's `Check-Out` was left blank.
- **Blocker Radar:** Highlight tasks postponed/carried over 3+ times.
- **WFO / On-Call Swaps:** Peer-to-peer day swap requests within a department with manager visibility.

### 6.6 Billable vs. Non-Billable Hours & Project Utilization
- Tag worklog types or Jira projects as **Billable**, **Internal**, or **R&D** (with optional hourly rates) for project utilization reports.

### 6.7 Power-User Productivity & Analytics
- **Natural Language `⌘K` Entry:** Parse commands like `"log 2h PROJ-101 fix yesterday"` or `"mark Dec 26 Leave"`.
- **Split Remaining Hours:** Select 2–4 tickets and distribute remaining daily office hours evenly or by percentage.
- **Reusable Task Bundles (Snippets):** On-demand task templates (e.g., *"Release Day"*) insertable in 1 click.
- **Persistent Top-Bar Focus Timer & Break Deduction:** Always-visible active timer with Pause/Break tracking.
- **Deep Work vs. Meetings Breakdown:** Categorize time (`Deep Work`, `Meetings`, `Reviews`, `Support`).
- **Forecasting & Trends:** Leave-lapse risk alerts, burnout/overtime streak warnings, multi-cycle comparison, Year-in-Review card, and opt-in consistency streaks.
- **Calendar UX & Offline PWA:** `Shift+Click`/drag-select bulk marking, keyboard shortcuts (`W`, `H`, `L`), `12h`/`24h` & date format preferences, and offline-capable PWA sync.

---

## 7. Phase 5 — Enterprise Governance, Branding & Lifecycle

### 7.1 Org & Department Policy Handbook
- Admin-editable Markdown **Policies & Guidelines** tab scoped per Organization and Department.

### 7.2 Per-Organization Branding
- Custom Org Logo, Display Name, default theme, and branded Printable Cycle Reports.

### 7.3 Onboarding & Offboarding Checklists
- Starter checklists for new joiners and 1-click Admin offboarding (revoke access/tokens, export final timesheet, archive account while preserving audit history).

### 7.4 Session Security, Data Retention & Sandbox Simulator
- Active session/device viewer with remote sign-out and org-configurable session timeouts.
- Configurable log retention windows and GDPR-compliant personal data export.
- **Rule Sandbox Simulator:** Admin dry-run preview of proposed rule changes against a sample cycle before publishing.

---

## 8. High-Level Data Model Additions

| Table | Purpose |
| :--- | :--- |
| `organizations` | Org metadata, branding, domain auto-join, locked rule keys, default config JSON |
| `departments` | Dept metadata (`org_id`), shift profile, rule overrides JSON, seat capacity |
| `users` (extended) | Add `org_id`, `dept_id`, `role`, `onboarding_completed`, `employment_type` |
| `role_permissions` | Default allowed action keys per role |
| `user_action_overrides` | Per-user `allow` / `revoke` overrides for specific action keys |
| `leave_requests` | Approval workflow queue (`status`, `reviewer_id`, `escalation_level`, `handover_note`) |
| `delegations` | Acting manager proxy assignments (`from_user_id`, `to_user_id`, `start_date`, `end_date`) |
| `org_holidays` | Shared Organization / Department holiday packs & optional holiday flags |
| `cycle_locks` | Frozen payment cycles per Org/Dept |
| `admin_audit_log` | Immutable governance log of all Admin/Manager actions |
| `webhooks` | Org-level outbound webhook endpoints and secrets |

---

## 9. Non-Functional Requirements
- **Security:** Every `/api/admin/*` and mutation endpoint must verify session authentication, role hierarchy, and per-user action permissions server-side. Never expose private user data (`user_notes`, personal Jira/Google tokens) to Admins.
- **Theming & Responsiveness:** All new screens (Onboarding, Comparison Modal, Admin Dashboard, Approvals, Team Board) must support `light`, `warm`, `slate`, and `midnight` themes and mobile/desktop viewports.
- **Backward Compatibility:** Existing single-user data and settings must migrate seamlessly without forcing re-onboarding.
