import { syncToSupabase } from "../../shared/supabaseSync.ts";

// ─────────────────────────────────────────────────────────────────────────
// SUPABASE SYNC BACKEND FUNCTION
//
// Called by the frontend data proxy (base44Client.js) after every successful
// create/update/delete/bulkCreate operation. Mirrors the change to Supabase
// via the PostgREST API using the service role key.
//
// This is a best-effort, fire-and-forget sync — Base44 remains the primary
// database. If the sync fails, the error is logged but the primary operation
// is unaffected.
//
// Payload: { entity: string, operation: "insert"|"update"|"delete"|"bulkInsert", data: any }
// ─────────────────────────────────────────────────────────────────────────

export default async function(req: Request): Promise<Response> {
  try {
    const body = await req.json();
    const { entity, operation, data } = body;

    if (!entity || !operation) {
      return Response.json({ error: "Missing entity or operation" }, { status: 400 });
    }

    const result = await syncToSupabase(entity, operation, data);

    if (!result.success) {
      return Response.json({ error: result.error }, { status: 500 });
    }

    return Response.json({ success: true });
  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
}