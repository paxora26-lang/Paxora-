import { createClientFromRequest } from 'npm:@base44/sdk@0.8.40';
import { syncToSupabase, ENTITY_TABLE_MAP } from '../../shared/supabaseSync.ts';
import { waitUntil } from 'base44:runtime';
import { secrets } from 'base44:runtime';

// ─────────────────────────────────────────────────────────────────────────
// SCHOOL MESSAGE BROADCAST — in-app + email queue for external SuperAgent
//
// Flow:
//   Admin sends message (send_email=true when Gmail is connected)
//   → in-app Message saved (visible in staff/student/parent portals)
//   → EMAIL NotificationJobs queued as 'pending' for recipients with email
//   → School's external SuperAgent drains the email queue via its own Gmail
//
// No emails are sent directly from Base44 — this avoids integration credit
// consumption. The external SuperAgent (one per school) owns the entire
// email sending lifecycle. If no Gmail is connected, only in-app messages
// are created (no email jobs are queued).
// ─────────────────────────────────────────────────────────────────────────

// Read recipients directly from Supabase (PostgREST).
async function readFromSupabase(table, schoolId, select = 'full_name,email,gmail,phone') {
  const url = secrets.get('SUPABASE_URL');
  const key = secrets.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !key) return [];
  try {
    const resp = await fetch(
      `${url}/rest/v1/${table}?select=${select}&school_id=eq.${encodeURIComponent(schoolId)}&limit=5000`,
      { headers: { apikey: key, Authorization: `Bearer ${key}`, Accept: 'application/json' } }
    );
    if (!resp.ok) return [];
    return await resp.json();
  } catch {
    return [];
  }
}

export default async function (req) {
  try {
    const base44 = createClientFromRequest(req);
    const svc = base44.asServiceRole;
    const body = await req.json();
    const { action, school_id, full_name } = body;

    if (!school_id) return Response.json({ error: 'School ID is required' }, { status: 400 });
    const schoolId = school_id;
    const adminFullName = full_name || 'Admin';

    if (action === 'queue') {
      const { title, body: messageBody, target, send_email } = body;
      if (!title?.trim() || !messageBody?.trim()) {
        return Response.json({ error: 'Title and message are required' }, { status: 400 });
      }

      // 1 ── Save in-app broadcast message (visible in portals)
      const message = await svc.entities.Message.create({
        school_id: schoolId,
        title,
        body: messageBody,
        target: target || 'all',
        sent_by: adminFullName,
      });
      waitUntil(syncToSupabase('Message', 'insert', message));

      // 2 ── Read school_identifier + agent config + email/SMS settings
      let agentEnabled = false;
      let agentName = null;
      let schoolIdentifier = '';
      let emailEnabled = false;
      let gmailConnected = false;
      try {
        const configs = await svc.entities.SchoolAIConfig.filter({ school_id: schoolId });
        if (configs.length > 0) {
          agentEnabled = !!configs[0].agent_enabled;
          agentName = configs[0].agent_name || null;
          schoolIdentifier = configs[0].school_identifier || '';
          emailEnabled = !!configs[0].email_enabled;
          gmailConnected = !!configs[0].gmail_connected;
        }
      } catch { /* best-effort */ }

      // 3 ── Resolve email recipients (when admin requests Gmail send and
      //      the school's Gmail is connected + email enabled).  Emails are
      //      NOT sent directly from Base44 — they are queued as 'pending'
      //      NotificationJobs for the school's external SuperAgent to drain
      //      via its own Gmail connection.  This avoids integration credit
      //      consumption.  If Gmail is not connected, no email jobs are
      //      queued and the message is delivered in-app only.
      const wantEmail = send_email && emailEnabled && gmailConnected;
      const emailRecipients = [];
      if (wantEmail) {
        if (target === 'parents' || target === 'all') {
          // Read both email (login) and gmail (notification Gmail).  Prefer
          // the gmail field — it's the address the parent actually uses for
          // receiving messages.  Fall back to email if gmail is not set.
          const parents = await readFromSupabase(ENTITY_TABLE_MAP.Parent, schoolId, 'full_name,email,gmail');
          for (const p of parents) {
            const email = (p.gmail || p.email || '').trim();
            if (email) emailRecipients.push({ email, name: p.full_name || '', role: 'parent' });
          }
        }
        if (target === 'students' || target === 'all') {
          const students = await readFromSupabase(ENTITY_TABLE_MAP.Student, schoolId, 'full_name,gmail');
          for (const s of students) {
            const email = (s.gmail || '').trim();
            if (email) emailRecipients.push({ email, name: s.full_name || '', role: 'student' });
          }
        }
        if (target === 'staff' || target === 'all') {
          const staff = await readFromSupabase(ENTITY_TABLE_MAP.StaffMember, schoolId, 'full_name,email');
          for (const s of staff) {
            const email = (s.email || '').trim();
            if (email) emailRecipients.push({ email, name: s.full_name || '', role: 'staff' });
          }
        }
      }

      // 4 ── Queue email NotificationJobs
      let emailQueued = 0;
      let created = [];

      if (emailRecipients.length > 0) {
        const uniqueEmails = [...new Set(emailRecipients.map(r => r.email))];
        const emailJobs = uniqueEmails.map((email) => {
          const r = emailRecipients.find((x) => x.email === email);
          return {
            school_id: schoolId,
            school_identifier: schoolIdentifier,
            notification_type: 'general_message',
            channel: 'email',
            recipient: email,
            recipient_name: r?.name || '',
            recipient_role: r?.role || '',
            subject: title,
            body: messageBody,
            status: 'pending',
            priority: 5,
          };
        });
        created = await svc.entities.NotificationJob.bulkCreate(emailJobs);
        waitUntil(syncToSupabase('NotificationJob', 'bulkInsert', created));
        emailQueued = created.length;
      }

      const queued = emailQueued;

      // 5 ── Email jobs are left as 'pending' for the school's external
      //    SuperAgent to drain via its own Gmail connection.  No emails are
      //    sent directly from Base44 — this avoids integration credit
      //    consumption.  If no Gmail is connected, no email jobs are queued
      //    and the message is delivered in-app only.

      const pendingReason = (send_email && !gmailConnected)
        ? 'Gmail not connected — message sent in-app only. Connect Gmail in SuperAdmin → AI Management.'
        : null;

      return Response.json({
        in_app: true,
        message_id: message.id,
        queued,
        email_queued: emailQueued,
        total_recipients: emailRecipients.length,
        agent_enabled: agentEnabled,
        pending_reason: pendingReason,
      });
    }

    return Response.json({ error: `Unknown action: "${action}"` }, { status: 400 });
  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
}