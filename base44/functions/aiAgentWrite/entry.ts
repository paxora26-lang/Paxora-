import { createClientFromRequest } from 'npm:@base44/sdk@0.8.40';
import { syncToSupabase } from '../../shared/supabaseSync.ts';
import { hasSmsBalance, deductSmsCredit } from '../../shared/smsBilling.ts';
import { secrets } from 'base44:runtime';

function utf8ToBase64(str) {
  return btoa(unescape(encodeURIComponent(str)));
}

export default async function(req) {
  try {
    const base44 = createClientFromRequest(req);
    const svc = base44.asServiceRole;

    const body = await req.json();
    const { operation } = body;

    // ── 0. AI ENABLED GATE ─────────────────────────────────────────
    // Same gate as agentSchoolData: the SuperAdmin's "Enable AI" action
    // is the single key for external SuperAgent access.  When school_id
    // is present in the request, verify AI is enabled for that school
    // before any operation runs.  This prevents an external agent that
    // somehow knows a school_id from writing data before the SuperAdmin
    // has explicitly enabled AI for the school.
    const gateSchoolId = body.school_id;
    if (gateSchoolId) {
      const gateConfigs = await svc.entities.SchoolAIConfig.filter({ school_id: gateSchoolId });
      if (!gateConfigs.length || !gateConfigs[0].ai_enabled) {
        return Response.json(
          { success: false, error: 'AI is not enabled for this school. Enable it in SuperAdmin → AI Management first.' },
          { status: 403 }
        );
      }
    }

    // ── 1. CREATE LOG ──────────────────────────────────────────────
    if (operation === 'create_log') {
      const {
        school_id, school_name, agent_name, agent_id, action,
        duration_ms, success, failure_reason, api_calls,
        messages_generated, sms_sent, emails_sent, errors, timestamp,
      } = body;

      if (!school_id || !action) {
        return Response.json(
          { success: false, error: 'school_id and action are required' },
          { status: 400 }
        );
      }

      // Auto-resolve denormalized display fields from the school's
      // SchoolAIConfig when the caller doesn't provide them.  The external
      // SuperAgent typically only sends school_id + action, so without this
      // the SuperAdmin log table shows blank school/agent names.
      let resolved = {};
      if (!school_name || !agent_name || !agent_id) {
        try {
          const configs = await svc.entities.SchoolAIConfig.filter({ school_id });
          if (configs.length > 0) {
            resolved = {
              school_name: configs[0].school_name || '',
              agent_name: configs[0].agent_name || '',
              agent_id: configs[0].agent_id || '',
            };
          }
        } catch { /* best-effort — leave blanks */ }
      }

      const data = {
        school_id,
        school_name: school_name || resolved.school_name || '',
        agent_name: agent_name || resolved.agent_name || '',
        agent_id: agent_id || resolved.agent_id || '',
        action,
        duration_ms: duration_ms || 0,
        success: success !== false,
        failure_reason: failure_reason || null,
        api_calls: api_calls || 0,
        messages_generated: messages_generated || 0,
        sms_sent: sms_sent || 0,
        emails_sent: emails_sent || 0,
        errors: errors || null,
        timestamp: timestamp || new Date().toISOString(),
      };

      const result = await svc.entities.AILog.create(data);
      return Response.json({ success: true, data: result });
    }

    // ── 2. CREATE NOTIFICATION JOBS ───────────────────────────────
    // Guards against the SuperAgent creating SMS twins of email broadcasts:
    // SMS jobs are rejected unless the school's config has sms_enabled=true.
    // Email jobs are rejected unless email_enabled=true.  This prevents the
    // channel-routing drift where the SuperAgent queues SMS for a broadcast
    // the admin only intended for Gmail.
    if (operation === 'create_notification_jobs') {
      const { jobs } = body;

      if (!Array.isArray(jobs) || jobs.length === 0) {
        return Response.json(
          { success: false, error: 'jobs array is required and must not be empty' },
          { status: 400 }
        );
      }

      // Resolve the school's channel flags from SchoolAIConfig
      const schoolId = jobs[0]?.school_id;
      let smsEnabled = false;
      let emailEnabled = false;
      if (schoolId) {
        try {
          const configs = await svc.entities.SchoolAIConfig.filter({ school_id: schoolId });
          if (configs.length > 0) {
            smsEnabled = !!configs[0].sms_enabled;
            emailEnabled = !!configs[0].email_enabled;
          }
        } catch { /* best-effort */ }
      }

      // Channel routing: when SMS is disabled, AUTOMATICALLY convert SMS
      // jobs to email jobs (when the parent has an email and email is
      // enabled).  This ensures messages are never silently dropped —
      // they are rerouted to the enabled channel instead.  Only reject
      // when neither channel can carry the message.
      const allowed = [];
      const rejected = [];
      const converted = [];
      for (const job of jobs) {
        if (job.channel === 'sms' && !smsEnabled) {
          // Try to reroute to email
          if (emailEnabled && job.recipient_email) {
            allowed.push({ ...job, channel: 'email', recipient: job.recipient_email });
            converted.push({ recipient: job.recipient, reason: 'SMS disabled — rerouted to email' });
            continue;
          }
          rejected.push({ recipient: job.recipient, reason: 'SMS not enabled and no email fallback available' });
          continue;
        }
        if (job.channel === 'email' && !emailEnabled) {
          rejected.push({ recipient: job.recipient, reason: 'Email not enabled for this school' });
          continue;
        }
        allowed.push(job);
      }

      if (allowed.length === 0) {
        return Response.json({
          success: false,
          error: 'All jobs were rejected — check sms_enabled / email_enabled for this school',
          rejected,
        }, { status: 400 });
      }

      const result = await svc.entities.NotificationJob.bulkCreate(allowed);
      return Response.json({ success: true, data: result, rejected, converted });
    }

    // ── 3. UPDATE CONFIG ──────────────────────────────────────────
    if (operation === 'update_config') {
      const { school_id, last_scan, next_scan, jobs_created, ...rest } = body;

      if (!school_id) {
        return Response.json(
          { success: false, error: 'school_id is required' },
          { status: 400 }
        );
      }

      const configs = await svc.entities.SchoolAIConfig.filter({ school_id });
      if (!configs.length) {
        return Response.json(
          { success: false, error: 'SchoolAIConfig not found for this school' },
          { status: 404 }
        );
      }

      // Build update payload from allowed fields
      const updateData = {};
      if (last_scan !== undefined) updateData.last_scan = last_scan;
      if (next_scan !== undefined) updateData.next_scan = next_scan;
      if (jobs_created !== undefined) updateData.jobs_created = jobs_created;
      // Allow any additional config fields passed in rest
      for (const [key, value] of Object.entries(rest)) {
        if (key !== 'operation') {
          updateData[key] = value;
        }
      }

      const result = await svc.entities.SchoolAIConfig.update(configs[0].id, updateData);

      // Sync to Supabase by school_id (not by Base44 id — the Supabase record
      // may have a different UUID).  The SuperAdmin page reads from Supabase,
      // so without this the config drifts between Base44 and Supabase.
      try {
        const supabaseUrl = secrets.get('SUPABASE_URL');
        const supabaseKey = secrets.get('SUPABASE_SERVICE_ROLE_KEY');
        if (supabaseUrl && supabaseKey && Object.keys(updateData).length > 0) {
          fetch(`${supabaseUrl}/rest/v1/school_ai_config?school_id=eq.${encodeURIComponent(school_id)}`, {
            method: 'PATCH',
            headers: {
              apikey: supabaseKey,
              Authorization: `Bearer ${supabaseKey}`,
              'Content-Type': 'application/json',
              Prefer: 'return=minimal',
            },
            body: JSON.stringify(updateData),
          }).catch(() => {});
        }
      } catch { /* best-effort sync */ }

      return Response.json({ success: true, data: result });
    }

    // ── 4. CREATE STATUS ──────────────────────────────────────────
    if (operation === 'create_status') {
      const {
        school_id, status, last_successful_scan, last_failed_scan,
        failure_reason, total_jobs_completed, total_jobs_failed,
        average_scan_duration, ...rest
      } = body;

      if (!school_id) {
        return Response.json(
          { success: false, error: 'school_id is required' },
          { status: 400 }
        );
      }

      const existing = await svc.entities.SchoolAIStatus.filter({ school_id });

      const data = {};
      if (status !== undefined) data.status = status;
      if (last_successful_scan !== undefined) data.last_successful_scan = last_successful_scan;
      if (last_failed_scan !== undefined) data.last_failed_scan = last_failed_scan;
      if (failure_reason !== undefined) data.failure_reason = failure_reason;
      if (total_jobs_completed !== undefined) data.total_jobs_completed = total_jobs_completed;
      if (total_jobs_failed !== undefined) data.total_jobs_failed = total_jobs_failed;
      if (average_scan_duration !== undefined) data.average_scan_duration = average_scan_duration;
      for (const [key, value] of Object.entries(rest)) {
        if (key !== 'operation') {
          data[key] = value;
        }
      }

      let result;
      if (existing.length) {
        result = await svc.entities.SchoolAIStatus.update(existing[0].id, data);
      } else {
        // Merge school_id into the create payload
        const createData = { school_id, ...data };
        // Ensure required denormalized fields have defaults
        if (!createData.school_name) createData.school_name = '';
        if (!createData.school_identifier) createData.school_identifier = '';
        result = await svc.entities.SchoolAIStatus.create(createData);
      }

      return Response.json({ success: true, data: result });
    }

    // ── 5. CHECK DUPLICATE (READ-ONLY) ───────────────────────────────
    if (operation === 'check_duplicate') {
      try {
        const { school_id, student_id, notification_type } = body;

        if (!school_id || !student_id || !notification_type) {
          return Response.json(
            { success: false, error: 'school_id, student_id, and notification_type are required' },
            { status: 400 }
          );
        }

        const existing = await svc.entities.NotificationJob.filter({
          school_id,
          student_id,
          notification_type,
        });

        // Get today's date as YYYY-MM-DD
        const today = new Date().toISOString().split('T')[0];

        // Check for active jobs created today
        const activeStatuses = ['pending', 'scheduled', 'sending', 'delivered'];
        const hasDuplicate = existing.some((job) => {
          if (!job.created_date) return false;
          const jobDate = new Date(job.created_date).toISOString().split('T')[0];
          return jobDate === today && activeStatuses.includes(job.status);
        });

        return Response.json({ success: true, duplicate: hasDuplicate });
      } catch (error) {
        return Response.json(
          { success: false, error: error.message || 'Error checking duplicate' },
          { status: 500 }
        );
      }
    }

    // ── 6. CANCEL REMINDERS ────────────────────────────────────────
    // Cancels pending notification jobs (e.g. fee reminders) after a
    // payment is received, so parents aren't sent stale reminders.
    if (operation === 'cancel_reminders') {
      try {
        const { school_id, student_id, notification_type } = body;

        if (!school_id || !student_id || !notification_type) {
          return Response.json(
            { success: false, error: 'school_id, student_id, and notification_type are required' },
            { status: 400 }
          );
        }

        const jobs = await svc.entities.NotificationJob.filter({
          school_id,
          student_id,
          notification_type,
        });

        const cancellableStatuses = ['pending', 'scheduled', 'retrying'];
        const toCancel = jobs.filter((j) =>
          cancellableStatuses.includes((j.status || '').toLowerCase())
        );

        let cancelled = 0;
        for (const job of toCancel) {
          await svc.entities.NotificationJob.update(job.id, { status: 'cancelled' });
          cancelled++;
        }

        return Response.json({ success: true, cancelled });
      } catch (error) {
        return Response.json(
          { success: false, error: error.message || 'Error cancelling reminders' },
          { status: 500 }
        );
      }
    }

    // ── 7. SEND EMAIL via the school's dedicated Gmail connector ──────
    // Called by the school's SuperAgent for each pending NotificationJob.
    // Uses the per-school Gmail connector (BYO_SHARED) when
    // gmail_connector_id is set in SchoolAIConfig; falls back to the shared
    // "School Gmail" connector otherwise. Sends a single email to one
    // recipient and returns success/failure so the agent can update the
    // job status via update_job_status.
    if (operation === 'send_email') {
      const { to, subject, recipient_name, sender_name, body: email_body, school_id } = body;

      if (!to || !subject || !email_body) {
        return Response.json(
          { success: false, error: 'to, subject, and body are required' },
          { status: 400 }
        );
      }

      // Read the school's gmail_connector_id (per-school isolation)
      let connectorId = null;
      if (school_id) {
        try {
          const configs = await svc.entities.SchoolAIConfig.filter({ school_id });
          if (configs.length > 0) {
            connectorId = configs[0].gmail_connector_id || null;
          }
        } catch { /* best-effort */ }
      }

      // Get the Gmail token — per-school connector takes priority
      let accessToken = null;
      try {
        if (connectorId) {
          const conn = await svc.connectors.getWorkspaceConnection(connectorId);
          accessToken = conn?.accessToken || null;
        } else {
          const conn = await svc.connectors.getConnection('gmail');
          accessToken = conn?.accessToken || null;
        }
      } catch {
        return Response.json(
          { success: false, error: 'Gmail connector not connected' },
          { status: 500 }
        );
      }

      if (!accessToken) {
        return Response.json(
          { success: false, error: 'Gmail connector has no access token' },
          { status: 500 }
        );
      }

      // Build the MIME message — Gmail uses the authenticated user as the
      // sender automatically, so we don't need to resolve the email address.
      // The "From" header is optional; Gmail fills it from the token.
      const senderName = sender_name || '';
      const greeting = recipient_name ? `Dear ${recipient_name},\n\n` : '';
      const fullBody = greeting + email_body;

      const mimeParts = [
        `To: ${to}`,
        `Subject: =?UTF-8?B?${utf8ToBase64(subject)}?=`,
        'MIME-Version: 1.0',
        'Content-Type: text/plain; charset=UTF-8',
        'Content-Transfer-Encoding: base64',
        '',
        utf8ToBase64(fullBody),
      ];
      if (senderName) {
        mimeParts.unshift(`From: ${senderName}`);
      }
      const mime = mimeParts.join('\r\n');
      const raw = utf8ToBase64(mime).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

      try {
        const sendRes = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
          method: 'POST',
          headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ raw }),
        });
        if (sendRes.ok) {
          const data = await sendRes.json();
          return Response.json({ success: true, message_id: data.id });
        }
        const errText = await sendRes.text();
        return Response.json(
          { success: false, error: `Gmail API ${sendRes.status}: ${errText}` },
          { status: 500 }
        );
      } catch (e) {
        return Response.json(
          { success: false, error: e.message || 'Network error sending email' },
          { status: 500 }
        );
      }
    }

    // ── 8. SEND SMS via Termii + deduct SMS credit ──────────────────
    // Called by the school's SuperAgent for each pending SMS NotificationJob.
    // Sends a single SMS to one recipient, deducts the per-SMS cost from the
    // school's SmsCredit balance, records a SmsTransaction, and returns
    // success/failure so the agent can update the job status via update_job_status.
    if (operation === 'send_sms') {
      const { school_id, job_id, recipient, body: sms_body, recipient_name, recipient_role, subject, notification_type } = body;

      if (!school_id || !recipient || !sms_body) {
        return Response.json(
          { success: false, error: 'school_id, recipient, and body are required' },
          { status: 400 }
        );
      }

      const configs = await svc.entities.SchoolAIConfig.filter({ school_id });
      if (!configs.length) {
        return Response.json({ success: false, error: 'SchoolAIConfig not found' }, { status: 404 });
      }
      const config = configs[0];

      if (!config.sms_enabled) {
        return Response.json({ success: false, error: 'SMS not enabled for this school' }, { status: 400 });
      }

      // Check sending window
      const now = new Date();
      const tz = config.timezone || 'Africa/Lagos';
      const tzTime = new Date(now.toLocaleString('en-US', { timeZone: tz }));
      const hh = String(tzTime.getHours()).padStart(2, '0');
      const mm = String(tzTime.getMinutes()).padStart(2, '0');
      const currentTimeStr = `${hh}:${mm}`;
      const startTime = config.allowed_sending_start_time || '08:00';
      const endTime = config.allowed_sending_end_time || '18:00';
      if (currentTimeStr < startTime || currentTimeStr > endTime) {
        return Response.json({ success: false, skipped: true, error: 'Outside sending window' });
      }

      // Check SMS balance
      const balCheck = await hasSmsBalance(school_id);
      if (!balCheck.ok) {
        return Response.json({ success: false, error: 'Insufficient SMS credit' });
      }

      // Read per-school HttpSMS credentials from the school's own config —
      // each school's Superagent is self-contained and uses its own gateway.
      const apiKey = config.httpsms_api_key;
      const fromNumber = config.httpsms_from_number;
      if (!apiKey) return Response.json({ success: false, error: 'School HttpSMS API key not configured' }, { status: 500 });
      if (!fromNumber) return Response.json({ success: false, error: 'School HttpSMS from-number not configured' }, { status: 500 });

      // Convert Nigerian numbers to international format
      let toNumber = (recipient || '').trim().replace(/\s+/g, '');
      if (toNumber.startsWith('0')) {
        toNumber = '+234' + toNumber.substring(1);
      } else if (toNumber.startsWith('234') && !toNumber.startsWith('+')) {
        toNumber = '+' + toNumber;
      }

      const content = 'Paxora | ' + (config.school_name || '') + ': ' + sms_body;

      try {
        const smsResponse = await fetch('https://api.httpsms.com/v1/messages/send', {
          method: 'POST',
          headers: { 'x-api-key': apiKey, 'Content-Type': 'application/json', 'Accept': 'application/json' },
          body: JSON.stringify({ content, from: fromNumber, to: toNumber }),
        });
        const smsData = await smsResponse.json();
        if (smsResponse.ok && smsData.status === 'success') {
          // Deduct SMS credit + record SmsTransaction
          try {
            await deductSmsCredit(school_id, {
              schoolIdentifier: config.school_identifier,
              schoolName: config.school_name,
              agentId: config.agent_id,
              agentName: config.agent_name,
              recipient: toNumber,
              recipientName: recipient_name,
              recipientRole: recipient_role,
              messageType: notification_type || 'general_message',
              subject: subject || '',
              body: sms_body,
              relatedJobId: job_id,
            });
          } catch { /* billing failure must not revert delivery */ }
          return Response.json({ success: true, message_id: smsData.id || smsData.message_id });
        }
        return Response.json({ success: false, error: 'httpSMS: ' + JSON.stringify(smsData) }, { status: 500 });
      } catch (e) {
        return Response.json({ success: false, error: e.message || 'Network error sending SMS' }, { status: 500 });
      }
    }

    // ── 9. UPDATE NOTIFICATION JOB STATUS (agent delivery updates) ──
    // Called by the school_messenger agent after it sends (or fails to
    // send) each email. Updates the job in Base44 AND syncs the status
    // change to Supabase, so the admin Email Delivery Log (which reads
    // Supabase-first) shows accurate delivered/failed/pending statuses.
    if (operation === 'update_job_status') {
      const { job_id, status, sent_time, error_message, retry_count } = body;

      if (!job_id || !status) {
        return Response.json(
          { success: false, error: 'job_id and status are required' },
          { status: 400 }
        );
      }

      const updates: Record<string, any> = { status };
      if (sent_time !== undefined) updates.sent_time = sent_time;
      if (error_message !== undefined) updates.error_message = error_message;
      if (retry_count !== undefined) updates.retry_count = retry_count;

      // Try the Base44 entity mirror first.  Some jobs exist in Supabase
      // but were never mirrored to Base44 (silent sync failures), so when
      // the Base44 update throws "not found", fall back to a direct
      // Supabase PATCH — the admin delivery log reads Supabase-first, so
      // the status must be corrected there regardless of the mirror state.
      let result = null;
      let base44Ok = false;
      try {
        result = await svc.entities.NotificationJob.update(job_id, updates);
        base44Ok = true;
      } catch (mirrorErr) {
        // Base44 mirror miss — update Supabase directly below.
      }

      // Always sync to Supabase (covers both the mirror-hit and mirror-miss
      // paths).  When the Base44 mirror missed, this is the source of truth.
      // Map 'cancelled' → 'failed' for Supabase because the Supabase
      // notification_job status CHECK constraint does not include 'cancelled'.
      try {
        const supabaseUrl = secrets.get('SUPABASE_URL');
        const supabaseKey = secrets.get('SUPABASE_SERVICE_ROLE_KEY');
        if (supabaseUrl && supabaseKey) {
          const supaUpdates = { ...updates };
          if (supaUpdates.status === 'cancelled') {
            supaUpdates.status = 'failed';
            if (!supaUpdates.error_message) supaUpdates.error_message = 'Cancelled';
          }
          await fetch(
            `${supabaseUrl}/rest/v1/notification_job?id=eq.${encodeURIComponent(job_id)}`,
            {
              method: 'PATCH',
              headers: {
                apikey: supabaseKey,
                Authorization: `Bearer ${supabaseKey}`,
                'Content-Type': 'application/json',
                Prefer: 'return=minimal',
              },
              body: JSON.stringify(supaUpdates),
            }
          );
        }
      } catch { /* best-effort Supabase sync */ }

      if (!base44Ok) {
        // Best-effort Base44 sync for the mirror-miss path (fire-and-forget).
        syncToSupabase('NotificationJob', 'update', { id: job_id, ...updates });
      }

      return Response.json({ success: true, data: result, base44_mirror: base44Ok });
    }

    // ── 10. CREATE AI JOB ─────────────────────────────────────────
    // Called by the external SuperAgent to queue an AI task (attendance
    // scan, fee scan, result notification, etc.) for a school.  These
    // jobs appear in the SuperAdmin AI Management → AI Job Queue for
    // the school, giving the SuperAdmin full visibility into what the
    // external agent is working on.
    if (operation === 'create_job') {
      const { school_id, job_type, priority, scheduled_time, payload, branch_id } = body;
      if (!school_id || !job_type) {
        return Response.json(
          { success: false, error: 'school_id and job_type are required' },
          { status: 400 }
        );
      }
      const data = {
        school_id,
        job_type,
        priority: priority || 5,
        status: 'pending',
        created_time: new Date().toISOString(),
        scheduled_time: scheduled_time || new Date().toISOString(),
        payload: payload || {},
        branch_id: branch_id || null,
      };
      const result = await svc.entities.AIJob.create(data);
      syncToSupabase('AIJob', 'create', result);
      return Response.json({ success: true, data: result });
    }

    // ── 11. UPDATE AI JOB STATUS ──────────────────────────────────
    // Called by the external SuperAgent to move an AI job through its
    // lifecycle (pending → running → completed/failed).  The school_id
    // is verified against the job's school_id to prevent cross-tenant
    // updates, and the status change syncs to Supabase so the SuperAdmin
    // AI Job Queue stays accurate in real time.
    if (operation === 'update_job') {
      const { job_id, school_id, status, started_time, completed_time, error_message, retry_count } = body;
      if (!job_id || !status || !school_id) {
        return Response.json(
          { success: false, error: 'job_id, school_id, and status are required' },
          { status: 400 }
        );
      }
      // Verify the job belongs to the locked school.
      const jobs = await svc.entities.AIJob.filter({ id: job_id, school_id });
      if (!jobs.length) {
        return Response.json(
          { success: false, error: 'Job not found in this school' },
          { status: 404 }
        );
      }
      const updates: Record<string, any> = { status };
      if (started_time !== undefined) updates.started_time = started_time;
      if (completed_time !== undefined) updates.completed_time = completed_time;
      if (error_message !== undefined) updates.error_message = error_message;
      if (retry_count !== undefined) updates.retry_count = retry_count;
      const result = await svc.entities.AIJob.update(job_id, updates);
      syncToSupabase('AIJob', 'update', { id: job_id, ...updates });
      return Response.json({ success: true, data: result });
    }

    // ── UNKNOWN OPERATION ─────────────────────────────────────────
    return Response.json(
      { success: false, error: `Unknown operation: ${operation}` },
      { status: 400 }
    );

  } catch (error) {
    return Response.json(
      { success: false, error: error.message || 'Internal server error' },
      { status: 500 }
    );
  }
}