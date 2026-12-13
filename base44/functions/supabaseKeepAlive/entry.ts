// ─────────────────────────────────────────────────────────────────────────
// SUPABASE KEEP-ALIVE — prevents the database from entering sleep mode.
//
// Supabase free-tier projects auto-pause after 1 week of API inactivity.
// This scheduled function runs a lightweight SELECT every 6 days so the
// project never sleeps, ensuring the first user after a quiet period
// (holidays, breaks) gets a fast response instead of a 5-10s cold start.
//
// Scheduled via function.jsonc automations (runs without a user context).
// ─────────────────────────────────────────────────────────────────────────

import { secrets } from "base44:runtime";

export default async function () {
  const url = secrets.get("SUPABASE_URL");
  const key = secrets.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) {
    return Response.json({ ok: false, error: "Supabase not configured" }, { status: 500 });
  }

  try {
    // Lightweight query — selects a single row from the smallest table.
    // This counts as API activity and resets the inactivity timer.
    const resp = await fetch(`${url}/rest/v1/school?select=id&limit=1`, {
      headers: {
        apikey: key,
        Authorization: `Bearer ${key}`,
        Accept: "application/json",
      },
    });

    return Response.json({
      ok: resp.ok,
      status: resp.status,
      timestamp: new Date().toISOString(),
    });
  } catch (error: any) {
    return Response.json({ ok: false, error: error.message }, { status: 500 });
  }
}