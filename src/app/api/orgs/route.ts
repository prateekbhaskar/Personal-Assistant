import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { parseDomains, parseJsonSafe } from "@/lib/org";
import type { CalendarSettings } from "@/lib/calendar";

export async function GET() {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const db = await getDb();
  const orgs = await db
    .prepare(
      "SELECT id, name, slug, domain, settings_json, locked_keys_json, created_at FROM organizations ORDER BY name ASC"
    )
    .all<{
      id: string;
      name: string;
      slug: string;
      domain: string;
      settings_json: string;
      locked_keys_json: string;
      created_at: string;
    }>();

  const departments = await db
    .prepare(
      "SELECT id, org_id, name, settings_json, locked_keys_json, created_at FROM departments ORDER BY name ASC"
    )
    .all<{
      id: string;
      org_id: string;
      name: string;
      settings_json: string;
      locked_keys_json: string;
      created_at: string;
    }>();

  const emailDomain = user.email.split("@")[1]?.toLowerCase() || "";

  return NextResponse.json({
    organizations: orgs.map((o) => {
      const domains = parseDomains(o.domain);
      return {
        id: o.id,
        name: o.name,
        slug: o.slug,
        domain: o.domain,
        domains,
        settings: parseJsonSafe<Partial<CalendarSettings>>(o.settings_json, {}),
        lockedKeys: parseJsonSafe<string[]>(o.locked_keys_json, []),
        matchesUserDomain: Boolean(emailDomain) && domains.includes(emailDomain),
      };
    }),
    departments: departments.map((d) => ({
      id: d.id,
      orgId: d.org_id,
      name: d.name,
      settings: parseJsonSafe<Partial<CalendarSettings>>(d.settings_json, {}),
      lockedKeys: parseJsonSafe<string[]>(d.locked_keys_json, []),
    })),
  });
}
