# Personal AI Assistant — Architecture & Feature Blueprint

A comprehensive plan for building a **Personal AI Assistant** accessible via a **Web UI**, unifying **Calendar**, **Tasks**, **Jira Tickets**, and **Personal Finance** into a single intelligent, action-oriented workspace.

---

## 1. How to Achieve This (Architecture & Tech Stack)

To make an AI assistant genuinely useful (not just a chat wrapper), it needs **tool-calling capabilities**, **persistent memory**, **secure third-party integrations**, and a **hybrid UI** that blends conversation with structured dashboards.

### High-Level Architecture

```mermaid
flowchart TD
    UI["Web UI (Next.js / React + Chat & Dashboards)"] --> API["API Gateway / Auth (OAuth2 / JWT)"]
    API --> Orch["AI Agent Orchestrator (Tool Calling + Planning + HITL)"]
    Orch --> Mem["Memory & State (PostgreSQL + pgvector + Redis)"]
    Orch --> Tools["Tool & MCP Integration Layer"]
    Tools --> Cal["Calendar (Google Calendar / CalDAV)"]
    Tools --> Task["Tasks (Internal DB / Todoist / Linear)"]
    Tools --> Jira["Jira (Atlassian REST API / MCP)"]
    Tools --> Fin["Finance (Plaid / Bank CSV / Splitwise / Ledger DB)"]
```

### Recommended Tech Stack

| Layer | Recommended Option | Why It Fits |
| :--- | :--- | :--- |
| **Frontend (Web UI)** | **Next.js (React) + Tailwind CSS + shadcn/ui** | Fast to build, great for streaming AI responses, interactive widgets, calendars, and Kanban/task views. Can be installed as a PWA on mobile. |
| **Backend & Agent Runtime** | **Python (FastAPI + LangGraph / PydanticAI)** or **TypeScript (Vercel AI SDK / Mastra)** | Python excels for data/finance parsing and agent graphs; TypeScript keeps everything in one language with Next.js. |
| **LLM Strategy** | **Multi-model routing** (e.g., Gemini / Claude / GPT + optional local Ollama) | Use fast, cheap models for classification/routing and stronger models for planning, coding, or multi-step reasoning. |
| **Database & Memory** | **PostgreSQL + `pgvector`** | Stores structured data (tasks, finance ledger, audit logs) alongside vector embeddings for semantic search and long-term memory. |
| **Background Jobs** | **BullMQ (Redis)** or **Celery / Temporal / Cron** | Needed for morning briefings, recurring bill checks, Jira status polling, and scheduled reminders. |
| **Integration Protocol** | **REST APIs + MCP (Model Context Protocol)** | MCP lets you plug in standardized tool servers (Jira, Google Calendar, Filesystem, etc.) without writing brittle glue code for every tool. |

---

## 2. Core Functionality Breakdown

### A. Calendar Management
- **Integrations:** Google Calendar API, Microsoft Graph (Outlook), or CalDAV (Apple/iCloud).
- **Capabilities:**
  - Natural language scheduling (*"Find a 45-min slot with Alex next Tuesday afternoon"*).
  - Conflict detection, buffer time enforcement, and timezone handling.
  - **Time-blocking:** Automatically reserve focus blocks on your calendar for high-priority tasks or Jira tickets.

### B. Task Management
- **Storage:** Build a clean internal task engine in Postgres (with optional two-way sync to Todoist, Apple Reminders, or Notion).
- **Capabilities:**
  - Natural language capture with auto-tagging, due dates, and priority estimation.
  - Subtask breakdown: *"Break down 'Prepare Q4 tax filing' into actionable steps."*
  - Recurring habits and smart snoozing based on calendar load.

### C. Jira Ticket Management
- **Integrations:** Jira Cloud REST API (OAuth 2.0 3LO or API Token) / Atlassian MCP.
- **Capabilities:**
  - Summarize assigned tickets, sprint progress, and blockers.
  - Draft or create tickets from rough notes or meeting transcripts.
  - Transition ticket statuses, log work time, and post formatted comments (with confirmation before writing).
  - Link Jira tickets directly to personal tasks and calendar focus blocks.

### D. Finance Management
- **Data Sources:**
  - **Automated:** Plaid / TrueLayer / Yodlee (for live bank/card feeds, depending on region).
  - **Manual / Semi-auto:** CSV/OFX bank statement importer, receipt OCR (via multimodal LLM), and email/SMS transaction parsing.
- **Capabilities:**
  - Double-entry or simple categorized ledger (Income, Expense, Investments, Subscriptions).
  - Natural language querying (*"How much did I spend on dining out this month vs. last month?"*).
  - Budget alerts, subscription renewal tracking, and net-worth / cash-flow dashboards.

---

## 3. Additional Functionality You Could Add

Once the 4 core pillars are connected, these additions multiply the assistant's value:

1. **Email & Notification Triage (Gmail / Outlook)**
   - Summarize unread newsletters/threads, extract action items into **Tasks**, extract invoices/receipts into **Finance**, and detect meeting invites for **Calendar**.
2. **Personal Knowledge Base ("Second Brain")**
   - Upload PDFs, markdown notes, bookmarks, or meeting transcripts indexed in `pgvector`. Ask questions across your own notes and link them to Jira tickets or tasks.
3. **Proactive Daily Briefings & Evening Wrap-ups**
   - **8:00 AM Digest:** Today's meetings, top 3 tasks, urgent Jira updates, and upcoming bill due dates.
   - **6:00 PM Wrap-up:** What got done, tasks to roll over, and tomorrow's prep.
4. **Meeting Prep & Post-Meeting Automation**
   - 15 minutes before a meeting, pull relevant Jira tickets, past notes, and attendee context. Afterward, convert raw notes into Jira comments and follow-up tasks.
5. **Goal & Habit Tracking**
   - Track quarterly personal/career goals and tie daily tasks back to them.
6. **Travel & Document Vault**
   - Parse flight/hotel confirmations into Calendar + Finance, and store passport/warranty/insurance expiry reminders.

---

## 4. Well-Suited Features (UX & AI Design)

To make the Web UI feel like a true assistant rather than a generic chatbot, prioritize these features:

### 1. Hybrid UI: Chat + Interactive Widgets (Generative UI)
- Instead of walls of text, have the assistant render **structured UI cards** inline in chat:
  - A **Calendar proposal card** with *Accept / Reschedule* buttons.
  - A **Jira ticket preview card** before creating/updating an issue.
  - **Finance charts** (spending breakdown, monthly trend) and editable transaction tables.
- Include dedicated sidebar views (**Today**, **Calendar**, **Tasks**, **Jira Board**, **Finance**, **Chat**) so you can browse visually *and* command via chat.

### 2. Human-in-the-Loop (HITL) Approval Gates
- Classify every AI tool into **Read** vs. **Write/Destructive**:
  - *Read* (fetch calendar, list Jira tickets, query spending): execute automatically.
  - *Write* (send email, move Jira ticket to Done, add/modify calendar invite, log expense): show a **Confirm / Edit / Cancel** preview before execution.

### 3. Cross-Domain Intelligence (The Real Superpower)
Connect the 4 domains together so they inform each other:
- **Jira + Calendar:** *"I have 3 high-priority Jira bugs due Friday—block 2 hours each morning on my calendar."*
- **Finance + Tasks + Calendar:** *"My car insurance renews in 10 days for \$450—create a task to review quotes and add a payment reminder."*
- **Calendar + Tasks:** Detect an overbooked day and proactively suggest which low-priority tasks to defer.

### 4. Long-Term Memory & Preferences
- Remember user preferences (e.g., *"I don't take meetings before 10 AM"*, *"Categorize Uber Eats under Dining Out"*, *"My Jira default project is ENG"*).
- Store preferences as editable rules in the Web UI so you can inspect and correct what the assistant remembers.

### 5. Voice Input & Quick Command Bar (`Cmd+K`)
- A global `Cmd+K` command palette for instant capture (*"Spent \$18 on lunch"*, *"Remind me to review PR #42 at 4pm"*).
- Optional speech-to-text (Whisper / browser Web Speech API) for hands-free brain dumps.

### 6. Observability, Audit Log & Cost Control
- **Action Audit Log:** A full history of every tool call the AI made, what data it changed, and a one-click undo where possible.
- **Token/Cost Dashboard:** Track LLM usage per day/month and route simple tasks to lightweight models.

---

## 5. Security & Privacy Best Practices

Because this system touches **financial data**, **work Jira tickets**, and **personal schedules**:
- **Encrypt secrets at rest:** Store OAuth tokens and API keys encrypted (e.g., KMS or AES-256-GCM envelope encryption).
- **Least-privilege scopes:** Request read-only scopes where write access isn't needed.
- **Single-user / Self-hosted first:** Start with strict authentication (e.g., Passkeys / OAuth / Tailscale or VPN for private access) before exposing anything publicly.
- **PII / Financial redaction:** Avoid sending raw account numbers or sensitive PII to external LLM APIs; pass anonymized IDs or local summaries instead.

---

## 6. Suggested Phased Roadmap

| Phase | Focus | Deliverables |
| :--- | :--- | :--- |
| **Phase 1: MVP** | Core Web UI + Chat + Tasks + Calendar | Auth, Postgres setup, Chat UI with tool calling, internal Task CRUD, Google Calendar read/write, HITL confirmation UI. |
| **Phase 2: Work & Money** | Jira + Finance + Dashboards | Jira OAuth/API integration, CSV/manual Finance ledger + receipt OCR, dedicated Today / Finance / Jira dashboard views. |
| **Phase 3: Proactive AI** | Automations & Cross-Domain | Morning/evening briefings, background cron jobs, `pgvector` semantic memory, automatic time-blocking. |
| **Phase 4: Polish & Scale** | Voice, Email & Mobile PWA | `Cmd+K` quick capture, Gmail/Outlook triage, voice input, mobile PWA optimizations, full audit & undo logs. |
