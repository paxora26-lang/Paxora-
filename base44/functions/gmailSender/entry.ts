import { createClientFromRequest } from 'npm:@base44/sdk@0.8.40';

// ─────────────────────────────────────────────────────────────────────────
// gmailSender — drains queued email NotificationJobs for a school and sends
// them via the SHARED Gmail connector.
//
// MULTI-CHANNEL BATCH PROCESSING:
//   • Max 50 jobs per call (batch processing)
//   • Marks each job as "sending" before send to prevent duplicate pickup
//   • Only reads "pending" / "retrying" jobs — skips "sending" / "delivered" / "failed"
//   • Failure isolation: one bad email never stops the batch
//   • Returns remaining pending count for the caller
// ─────────────────────────────────────────────────────────────────────────

const MAX_BATCH = 50;
const MAX_RETRIES = 3;

function utf8ToBase64(str) {
  const bytes = new TextEncoder().encode(str);
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary);
}
function base64UrlEncode(str) {
  return utf8ToBase64(str).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export default async function(req) {
  try {
    const base44 = createClientFromRequest(req);
    const body = await req.json();
    // school_identifier is OPTIONAL. When omitted, the function processes
    // ALL pending email jobs across every school — no school_id filter.
    const schoolIdentifier = body.school_identifier;
    let schoolId = null;

    if (schoolIdentifier) {
      const schoolConfigs = await base44.asServiceRole.entities.SchoolAIConfig.filter({ school_identifier: schoolIdentifier });
      if (!schoolConfigs || schoolConfigs.length === 0) return Response.json({ success: false, error: "No school found: " + schoolIdentifier }, { status: 404 });
      schoolId = schoolConfigs[0].school_id || schoolConfigs[0].data?.school_id;
    }

    // Per-school Gmail connector cache: school_id → connectorId
    // When a school has gmail_connector_id set, use getWorkspaceConnection;
    // otherwise fall back to the shared getConnection('gmail').
    const connectorCache = new Map();
    let sharedToken = null;
    let sharedTokenFetched = false;

    async function getGmailTokenForSchool(jobSchoolId) {
      // No school_id → use shared connector
      if (!jobSchoolId) {
        if (!sharedTokenFetched) {
          try {
            const conn = await base44.asServiceRole.connectors.getConnection('gmail');
            sharedToken = conn.accessToken;
          } catch (e) {
            sharedTokenFetched = true;
            throw new Error('Shared Gmail not connected');
          }
          sharedTokenFetched = true;
        }
        return sharedToken;
      }

      // Check cache for this school's connector ID
      let connectorId = connectorCache.get(jobSchoolId);
      if (connectorId === undefined) {
        try {
          const configs = await base44.asServiceRole.entities.SchoolAIConfig.filter({ school_id: jobSchoolId });
          connectorId = configs[0]?.gmail_connector_id || null;
        } catch { connectorId = null; }
        connectorCache.set(jobSchoolId, connectorId);
      }

      // Per-school connector
      if (connectorId) {
        try {
          const conn = await base44.asServiceRole.connectors.getWorkspaceConnection(connectorId);
          return conn.accessToken;
        } catch {
          throw new Error('Per-school Gmail not connected: ' + connectorId);
        }
      }

      // Fall back to shared connector
      if (!sharedTokenFetched) {
        try {
          const conn = await base44.asServiceRole.connectors.getConnection('gmail');
          sharedToken = conn.accessToken;
        } catch (e) {
          sharedTokenFetched = true;
          throw new Error('Shared Gmail not connected');
        }
        sharedTokenFetched = true;
      }
      return sharedToken;
    }

    // Pre-fetch the token for the specified school (or shared)
    let gmailToken;
    try {
      gmailToken = await getGmailTokenForSchool(schoolId);
    } catch (e) {
      return Response.json({ success: false, error: "Gmail not connected", details: e.message }, { status: 500 });
    }

    // DUPLICATE PROTECTION: only read jobs in "pending" or "retrying" status.
    // Skip "sending", "delivered", and "failed" so two concurrent processors
    // never pick up the same job. When schoolId is null, no school_id filter
    // is applied — all schools' jobs are read.
    const pendingFilter = schoolId ? { school_id: schoolId, channel: "email", status: "pending" } : { channel: "email", status: "pending" };
    const retryingFilter = schoolId ? { school_id: schoolId, channel: "email", status: "retrying" } : { channel: "email", status: "retrying" };
    const pending = await base44.asServiceRole.entities.NotificationJob.filter(pendingFilter);
    const retrying = await base44.asServiceRole.entities.NotificationJob.filter(retryingFilter);
    let allJobs = [...(pending || []), ...(retrying || [])];

    // BATCH PROCESSING: only process max 50 jobs per call
    allJobs = allJobs.slice(0, MAX_BATCH);

    if (allJobs.length === 0) {
      const remaining = await base44.asServiceRole.entities.NotificationJob.filter(pendingFilter);
      return Response.json({ success: true, message: "No pending email jobs", processed: 0, sent: 0, failed: 0, remaining: remaining.length });
    }

    let sent = 0, failed = 0, retried = 0;
    const errors = [];

    for (const job of allJobs) {
      const jobId = job.id || job._id;
      const jd = job.data || job;
      try {
        const to = jd.recipient || "";
        // Subject already contains "Paxora | {school_name}: ..." — use as-is, NO prefix.
        const subject = jd.subject || "School Notification";
        const emailBody = jd.body || jd.message || "";

        if (!to) {
          await base44.asServiceRole.entities.NotificationJob.update(jobId, { status: "failed", error_message: "No recipient" });
          failed++;
          errors.push("Job " + jobId + ": No recipient");
          continue;
        }

        // Mark as "sending" BEFORE the API call so concurrent processors
        // (Email Trigger Sender / Email Queue Processor) skip this job.
        await base44.asServiceRole.entities.NotificationJob.update(jobId, { status: "sending" });

        // Resolve the Gmail token for THIS job's school (per-school isolation)
        const jobSchoolId = jd.school_id || schoolId;
        let token;
        try {
          token = await getGmailTokenForSchool(jobSchoolId);
        } catch (tokenErr) {
          const rc = (jd.retry_count || 0) + 1;
          const ns = rc < MAX_RETRIES ? "retrying" : "failed";
          await base44.asServiceRole.entities.NotificationJob.update(jobId, { status: ns, retry_count: rc, error_message: tokenErr.message });
          if (ns === "retrying") retried++; else failed++;
          errors.push("Job " + jobId + ": " + tokenErr.message);
          continue;
        }

        const mime = ["To: " + to, "Subject: " + subject, "Content-Type: text/plain; charset=UTF-8", "", emailBody].join("\r\n");
        const encoded = base64UrlEncode(mime);

        const res = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/messages/send", {
          method: "POST",
          headers: { "Authorization": "Bearer " + token, "Content-Type": "application/json" },
          body: JSON.stringify({ raw: encoded })
        });

        if (res.ok) {
          await base44.asServiceRole.entities.NotificationJob.update(jobId, { status: "delivered", sent_time: new Date().toISOString() });
          sent++;
        } else {
          // FAILURE ISOLATION: log error, set retrying/failed, continue to next job
          const err = await res.text();
          const rc = (jd.retry_count || 0) + 1;
          const ns = rc < MAX_RETRIES ? "retrying" : "failed";
          await base44.asServiceRole.entities.NotificationJob.update(jobId, { status: ns, retry_count: rc, error_message: err });
          if (ns === "retrying") retried++; else failed++;
          errors.push("Job " + jobId + ": " + err);
        }
      } catch (e) {
        // FAILURE ISOLATION: log error, set retrying/failed, continue to next job
        const rc = (jd.retry_count || 0) + 1;
        const ns = rc < MAX_RETRIES ? "retrying" : "failed";
        await base44.asServiceRole.entities.NotificationJob.update(jobId, { status: ns, retry_count: rc, error_message: e.message });
        failed++;
        errors.push("Job " + jobId + ": " + e.message);
      }
    }

    // RETURN REMAINING COUNT: how many pending jobs still await processing
    const remaining = await base44.asServiceRole.entities.NotificationJob.filter(pendingFilter);

    return Response.json({ success: true, processed: allJobs.length, sent, failed, retried, errors, remaining: remaining.length });
  } catch (error) {
    return Response.json({ success: false, error: error.message }, { status: 500 });
  }
}