import { createClientFromRequest } from 'npm:@base44/sdk@0.8.40';
import { waitUntil, secrets } from "base44:runtime";

// ─────────────────────────────────────────────────────────────────────────
// GMAIL CONNECTION STATUS — per-school Gmail connector isolation.
//
// Each school can have its own dedicated workspace Gmail connector
// (BYO_SHARED mode). The connector ID is stored in SchoolAIConfig.
//
// If gmail_connector_id is set → use getWorkspaceConnection(connectorId)
// If not set → fall back to the shared "School Gmail" connector
//
// The SuperAdmin registers and connects per-school Gmail connectors from
// the Base44 dashboard (Settings → OAuth Connectors). School admins NEVER
// see OAuth redirects — they only see the read-only connection status.
// ─────────────────────────────────────────────────────────────────────────

export default async function (req) {
  try {
    const base44 = createClientFromRequest(req);
    const svc = base44.asServiceRole;

    const body = await req.json().catch(() => ({}));
    const school_id = body.school_id;

    // Read the school's gmail_connector_id (if set).
    // The school_id passed by SuperAdmin pages is the Base44 School entity
    // ID, which can differ from the Supabase UUID stored in the config.
    // Fall back to matching by school_identifier to bridge the gap.
    let connectorId = null;
    let resolvedConfigId = null;
    let storedGmailConnected = false;
    let storedGmailAddress = null;
    if (school_id) {
      try {
        let configs = await svc.entities.SchoolAIConfig.filter({ school_id });
        if (configs.length === 0) {
          // Try by school_identifier — look up the school's identifier
          try {
            const schools = await svc.entities.School.filter({ id: school_id });
            if (schools.length > 0 && schools[0].school_identifier) {
              configs = await svc.entities.SchoolAIConfig.filter({ school_identifier: schools[0].school_identifier });
            }
          } catch { /* best-effort */ }
        }
        if (configs.length > 0) {
          connectorId = configs[0].gmail_connector_id || null;
          resolvedConfigId = configs[0].id;
          storedGmailConnected = !!configs[0].gmail_connected;
          storedGmailAddress = configs[0].gmail_address || null;
        }
      } catch { /* best-effort */ }
    }

    let connected = false;
    let email = null;

    // ── Get the Gmail token ──
    // Only check the per-school connector. Schools without a dedicated
    // connector rely on their external SuperAgent for email sending —
    // Base44 has no Gmail token for them, so we report the stored values.
    let accessToken = null;
    try {
      if (connectorId) {
        const conn = await svc.connectors.getWorkspaceConnection(connectorId);
        accessToken = conn?.accessToken || null;
      }
    } catch {
      // Connector not connected or not registered
      accessToken = null;
    }

    if (accessToken) {
      connected = true;
      // Resolve the connected Gmail address via OAuth2 userinfo.
      try {
        const userinfoRes = await fetch('https://www.googleapis.com/oauth2/v1/userinfo', {
          headers: { Authorization: `Bearer ${accessToken}` },
        });
        if (userinfoRes.ok) {
          const userinfo = await userinfoRes.json();
          email = userinfo.email || null;
        }
      } catch { /* connected, just couldn't resolve email */ }
    } else if (storedGmailConnected) {
      // No Base44 connector, but the config records that the external
      // SuperAgent has a Gmail connection — report the stored values.
      connected = true;
      email = storedGmailAddress;
    }

    // Write gmail_connected + gmail_address back to SchoolAIConfig, and
    // backfill gmail_connector_id + agent_id to the Supabase copy (which may
    // have been created independently and never received these fields).
    if (resolvedConfigId) {
      try {
        // Re-fetch the config by its resolved ID (found earlier, which may
        // have matched via school_identifier rather than school_id).
        const configs = await svc.entities.SchoolAIConfig.filter({ id: resolvedConfigId });
        if (configs.length > 0) {
          const config = configs[0];
          const updates = {};
          if (config.gmail_connected !== connected) updates.gmail_connected = connected;
          if (config.gmail_address !== email && email) updates.gmail_address = email;

          if (Object.keys(updates).length > 0) {
            await svc.entities.SchoolAIConfig.update(config.id, updates);
          }

          // Sync to Supabase by the config's own school_id (the Supabase
          // UUID), NOT the school_id passed by the caller (which may be the
          // Base44 entity ID).  This ensures the PATCH hits the right row.
          const supabaseUrl = secrets.get('SUPABASE_URL');
          const supabaseKey = secrets.get('SUPABASE_SERVICE_ROLE_KEY');
          if (supabaseUrl && supabaseKey && config.school_id) {
            const supabasePayload = {
              ...updates,
              ...(config.gmail_connector_id ? { gmail_connector_id: config.gmail_connector_id } : {}),
              ...(config.agent_id ? { agent_id: config.agent_id } : {}),
            };
            if (Object.keys(supabasePayload).length > 0) {
              waitUntil(
                fetch(`${supabaseUrl}/rest/v1/school_ai_config?school_id=eq.${encodeURIComponent(config.school_id)}`, {
                  method: 'PATCH',
                  headers: {
                    apikey: supabaseKey,
                    Authorization: `Bearer ${supabaseKey}`,
                    'Content-Type': 'application/json',
                    Prefer: 'return=minimal',
                  },
                  body: JSON.stringify(supabasePayload),
                }).catch(() => {})
              );
            }
          }
        }
      } catch { /* best-effort — don't fail the status check */ }
    }

    return Response.json({ connected, email, connector_id: connectorId });
  } catch (error) {
    return Response.json({ connected: false, error: error.message }, { status: 500 });
  }
}