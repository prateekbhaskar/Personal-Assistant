const CUSTOM_STATUS_PALETTE = [
  "border-cyan-500/30 bg-cyan-500/15 text-cyan-500",
  "border-teal-500/30 bg-teal-500/15 text-teal-500",
  "border-fuchsia-500/30 bg-fuchsia-500/15 text-fuchsia-500",
  "border-orange-500/30 bg-orange-500/15 text-orange-500",
  "border-violet-500/30 bg-violet-500/15 text-violet-500",
  "border-lime-500/30 bg-lime-500/15 text-lime-500",
];

export function getJiraStatusBadgeClass(status: string): string {
  const s = status.trim().toLowerCase();
  if (!s) {
    return "border-[var(--border-main)] bg-[var(--bg-subtle)] text-[var(--text-muted)]";
  }
  if (
    /\b(done|closed|resolved|complete|completed|released|live|prod|deployed)\b/.test(
      s
    )
  ) {
    return "border-emerald-500/30 bg-emerald-500/15 text-emerald-500";
  }
  if (/\b(block|blocked|hold|impediment|reject|rejected|cancel|cancelled)\b/.test(s)) {
    return "border-rose-500/30 bg-rose-500/15 text-rose-500";
  }
  if (/\b(qa|test|testing|uat|staging|verify|verification)\b/.test(s)) {
    return "border-indigo-500/30 bg-indigo-500/15 text-indigo-500";
  }
  if (/\b(review|pr|approval|approve)\b/.test(s)) {
    return "border-purple-500/30 bg-purple-500/15 text-purple-500";
  }
  if (/\b(progress|dev|develop|developing|active|doing|working)\b/.test(s)) {
    return "border-sky-500/30 bg-sky-500/15 text-sky-500";
  }
  if (/\b(todo|to do|open|backlog|new|reopen|reopened|ready)\b/.test(s)) {
    return "border-amber-500/30 bg-amber-500/15 text-amber-500";
  }

  let hash = 0;
  for (let i = 0; i < s.length; i++) {
    hash = (hash * 31 + s.charCodeAt(i)) >>> 0;
  }
  return CUSTOM_STATUS_PALETTE[hash % CUSTOM_STATUS_PALETTE.length];
}
