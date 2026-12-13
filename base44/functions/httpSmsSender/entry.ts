import { createClientFromRequest } from 'npm:@base44/sdk@0.8.40';
import { secrets } from 'base44:runtime';
import { hasSmsBalance, deductSmsCredit } from "../../shared/smsBilling.ts";

// httpSmsSender — processes pending/retrying SMS NotificationJobs for a
// school and delivers them via the httpSMS (httpsms.com) API. Replaces the
// Termii provider. Secrets required: HTTPSMS_API_KEY, HTTPSMS_FROM_NUMBER
// (and optionally SCHOOL_IDENTIFIER as a default).

export default async function(req) {
  try {
    const base44 = createClientFromRequest(req);
    const svc = base44.asServiceRole;

    const body = await req.json();
    const schoolIdentifier = body.school_identifier || secrets.get('SCHOOL_IDENTIFIER');
    if (!schoolIdentifier) {
      return Response.json({ success: false, error: 'No SCHOOL_IDENTIFIER configured' }, { status: 400 });
    }

    const schoolConfigs = await svc.entities.SchoolAIConfig.filter({ school_identifier: schoolIdentifier });
    if (!schoolConfigs || schoolConfigs.length === 0) {
      return Response.json({ success: false, error: 'No school found: ' + schoolIdentifier }, { status: 404 });
    }
    const schoolId = schoolConfigs[0].school_id || schoolConfigs[0].data?.school_id;
    const schoolName = schoolConfigs[0].school_name || schoolConfigs[0].data?.school_name || '';

    // Read per-school HttpSMS credentials from the school's own SchoolAIConfig.
    // Each school's Superagent is self-contained — no platform-level SMS secrets.
    const apiKey = body.api_key || schoolConfigs[0].httpsms_api_key || secrets.get('HTTPSMS_API_KEY');
    const fromNumber = body.from_number || schoolConfigs[0].httpsms_from_number || secrets.get('HTTPSMS_FROM_NUMBER');
    if (!apiKey) return Response.json({ success: false, error: 'School HttpSMS API key not configured' }, { status: 500 });
    if (!fromNumber) return Response.json({ success: false, error: 'School HttpSMS from-number not configured' }, { status: 500 });

    const pendingJobs = await svc.entities.NotificationJob.filter({ school_id: schoolId, channel: 'sms', status: 'pending' });
    const retryingJobs = await svc.entities.NotificationJob.filter({ school_id: schoolId, channel: 'sms', status: 'retrying' });
    const allJobs = [...(pendingJobs || []), ...(retryingJobs || [])];
    if (allJobs.length === 0) {
      return Response.json({ success: true, message: 'No pending SMS jobs', processed: 0, sent: 0, failed: 0, remaining: 0 });
    }

    // Batch limit — process 50 jobs per call. httpSMS queues them; the Android
    // phone delivers at its natural rate (~10/min), so no delay is needed here.
    const batch = allJobs.slice(0, 50);

    let sent = 0, failed = 0, retried = 0;
    const errors = [];

    for (const job of batch) {
      const jobId = job.id || job._id;
      const jd = job.data || job;
      try {
        // Mark as 'sending' so a concurrent call doesn't pick up the same job.
        await svc.entities.NotificationJob.update(jobId, { status: 'sending' });
        // ── SMS credit pre-check: skip if the school has insufficient balance ──
        const balCheck = await hasSmsBalance(schoolId);
        if (!balCheck.ok) {
          await svc.entities.NotificationJob.update(jobId, { status: 'pending', error_message: 'Insufficient SMS credit — awaiting allocation' });
          continue;
        }
        let toRaw = jd.recipient || jd.phone_number || '';
        const rawContent = jd.body || jd.message || '';
        const content = 'Paxora | ' + schoolName + ': ' + rawContent;
        if (!toRaw) {
          await svc.entities.NotificationJob.update(jobId, { status: 'failed', error_message: 'No recipient phone number' });
          failed++;
          errors.push('Job ' + jobId + ': No recipient');
          continue;
        }
        if (!content) {
          await svc.entities.NotificationJob.update(jobId, { status: 'failed', error_message: 'No message content' });
          failed++;
          errors.push('Job ' + jobId + ': No message');
          continue;
        }

        // Convert Nigerian numbers to international format
        let toNumber = toRaw.trim().replace(/\s+/g, '');
        if (toNumber.startsWith('0')) {
          toNumber = '+234' + toNumber.substring(1);
        } else if (toNumber.startsWith('234') && !toNumber.startsWith('+')) {
          toNumber = '+' + toNumber;
        }

        const response = await fetch('https://api.httpsms.com/v1/messages/send', {
          method: 'POST',
          headers: { 'x-api-key': apiKey, 'Content-Type': 'application/json', 'Accept': 'application/json' },
          body: JSON.stringify({ content: content, from: fromNumber, to: toNumber })
        });

        if (response.ok) {
          const responseData = await response.json();
          if (responseData.status === 'success') {
            await svc.entities.NotificationJob.update(jobId, { status: 'delivered', sent_time: new Date().toISOString() });
            // ── Deduct ₦6 from the school's SMS credit balance ──
            try {
              await deductSmsCredit(schoolId, {
                schoolIdentifier,
                schoolName,
                agentId: schoolConfigs[0].agent_id,
                agentName: schoolConfigs[0].agent_name,
                recipient: toNumber,
                recipientName: jd.recipient_name,
                recipientRole: jd.recipient_role,
                messageType: jd.notification_type,
                subject: jd.subject,
                body: rawContent,
                relatedJobId: jobId,
              });
            } catch (e) { /* billing failure must not revert delivery status */ }
            sent++;
          } else {
            const rc = (jd.retry_count || 0) + 1;
            const ns = rc < 3 ? 'retrying' : 'failed';
            await svc.entities.NotificationJob.update(jobId, { status: ns, retry_count: rc, error_message: 'httpSMS: ' + JSON.stringify(responseData) });
            if (ns === 'retrying') retried++; else failed++;
            errors.push('Job ' + jobId + ': ' + JSON.stringify(responseData));
          }
        } else {
          const errorText = await response.text();
          const rc = (jd.retry_count || 0) + 1;
          const ns = rc < 3 ? 'retrying' : 'failed';
          await svc.entities.NotificationJob.update(jobId, { status: ns, retry_count: rc, error_message: errorText });
          if (ns === 'retrying') retried++; else failed++;
          errors.push('Job ' + jobId + ': ' + errorText);
        }
      } catch (e) {
        const rc = (jd.retry_count || 0) + 1;
        const ns = rc < 3 ? 'retrying' : 'failed';
        await svc.entities.NotificationJob.update(jobId, { status: ns, retry_count: rc, error_message: e.message });
        failed++;
        errors.push('Job ' + jobId + ': ' + e.message);
      }
    }

    const remainingJobs = await svc.entities.NotificationJob.filter({ school_id: schoolId, channel: 'sms', status: 'pending' });
    return Response.json({ success: true, processed: batch.length, sent, failed, retried, errors, remaining: remainingJobs.length });
  } catch (error) {
    return Response.json({ success: false, error: error.message }, { status: 500 });
  }
}