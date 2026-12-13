import { createClientFromRequest } from 'npm:@base44/sdk@0.8.40';
import { secrets } from 'base44:runtime';
import { hasSmsBalance, deductSmsCredit } from "../../shared/smsBilling.ts";

export default async function(req) {
  try {
    const base44 = createClientFromRequest(req);
    const svc = base44.asServiceRole;

    const body = await req.json();

    // ── Resolve school_id from SCHOOL_IDENTIFIER ───────────────────
    const schoolIdentifier = body.school_identifier || secrets.get('SCHOOL_IDENTIFIER');
    if (!schoolIdentifier) {
      return Response.json({ success: false, error: 'No SCHOOL_IDENTIFIER configured' }, { status: 400 });
    }

    // Look up school_id from SchoolAIConfig
    const schoolConfigs = await svc.entities.SchoolAIConfig.filter({
      school_identifier: schoolIdentifier
    }, undefined, 1);

    if (!schoolConfigs || schoolConfigs.length === 0) {
      return Response.json({ success: false, error: 'No school found for identifier: ' + schoolIdentifier }, { status: 404 });
    }

    const school_id = schoolConfigs[0].school_id || schoolConfigs[0].data?.school_id;
    if (!school_id) {
      return Response.json({ success: false, error: 'SchoolAIConfig has no school_id for identifier: ' + schoolIdentifier }, { status: 500 });
    }
    const config = schoolConfigs[0];

    // ── Check SMS enabled ────────────────────────────────────────────
    if (!config.sms_enabled) {
      return Response.json({ success: true, skipped: true, reason: 'SMS not enabled' });
    }

    // ── Check sending window ────────────────────────────────────────
    const now = new Date();
    const tz = config.timezone || 'Africa/Lagos';
    const lagosTime = new Date(now.toLocaleString('en-US', { timeZone: tz }));
    const currentHour = lagosTime.getHours();
    const currentMin = lagosTime.getMinutes();
    const currentTimeStr = `${String(currentHour).padStart(2, '0')}:${String(currentMin).padStart(2, '0')}`;
    const startTime = config.allowed_sending_start_time || '08:00';
    const endTime = config.allowed_sending_end_time || '18:00';
    if (currentTimeStr < startTime || currentTimeStr > endTime) {
      return Response.json({ success: true, skipped: true, reason: 'Outside sending window' });
    }

    // ── Read pending jobs ───────────────────────────────────────────
    const batchSize = config.max_messages_per_batch || 50;
    const pendingJobs = await svc.entities.NotificationJob.filter({ school_id, status: 'pending' }, undefined, batchSize);
    const retryingJobs = await svc.entities.NotificationJob.filter({ school_id, status: 'retrying' }, undefined, batchSize);

    const jobsToProcess = [
      ...pendingJobs.filter((j) => !j.scheduled_time || new Date(j.scheduled_time) <= now),
      ...retryingJobs.filter((j) => !j.scheduled_time || new Date(j.scheduled_time) <= now),
    ];

    if (!jobsToProcess.length) {
      return Response.json({ success: true, processed: 0, message: 'No pending jobs' });
    }

    const results = { processed: 0, delivered: 0, failed: 0, retrying: 0, errors: [] };
    const retryLimit = config.retry_limit || 3;
    const apiKey = secrets.get('TERMII_API_KEY');
    const senderId = secrets.get('TERMII_SENDER_ID');

    for (const job of jobsToProcess) {
      // Check retry limit
      if ((job.retry_count || 0) >= retryLimit) {
        await svc.entities.NotificationJob.update(job.id, {
          status: 'failed',
          error_message: 'Max retries exceeded',
        });
        results.failed++;
        continue;
      }

      // Update to Sending
      await svc.entities.NotificationJob.update(job.id, { status: 'sending' });

      // ── SMS credit pre-check: skip if the school has insufficient balance ──
      const balCheck = await hasSmsBalance(school_id);
      if (!balCheck.ok) {
        await svc.entities.NotificationJob.update(job.id, { status: 'pending', error_message: 'Insufficient SMS credit — awaiting allocation' });
        continue;
      }

      try {
        const termiiResponse = await fetch('https://api.termii.com/api/sms/send', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            api_key: apiKey,
            to: job.recipient,
            from: senderId || config.school_identifier || 'School',
            sms: job.body,
            type: 'plain',
            channel: 'generic',
          }),
        });

        const termiiData = await termiiResponse.json();

        if (termiiResponse.ok && (termiiData.code === 'ok' || termiiData.message_id)) {
          await svc.entities.NotificationJob.update(job.id, {
            status: 'delivered',
            sent_time: new Date().toISOString(),
            error_message: null,
          });
          // ── Deduct ₦6 from the school's SMS credit balance ──
          try {
            await deductSmsCredit(school_id, {
              schoolIdentifier: config.school_identifier,
              schoolName: config.school_name,
              agentId: config.agent_id,
              agentName: config.agent_name,
              recipient: job.recipient,
              recipientName: job.recipient_name,
              recipientRole: job.recipient_role,
              messageType: job.notification_type,
              subject: job.subject,
              body: job.body,
              relatedJobId: job.id,
            });
          } catch (e) { /* billing failure must not revert delivery status */ }
          results.delivered++;
        } else {
          throw new Error(termiiData.message || 'Termii API error');
        }
      } catch (error) {
        const retryCount = (job.retry_count || 0) + 1;
        const retryDelays = [10, 30, 60];
        const nextRetryMin = retryDelays[Math.min(retryCount - 1, 2)] || 60;
        const nextRetryTime = new Date(Date.now() + nextRetryMin * 60 * 1000);

        if (retryCount >= retryLimit) {
          await svc.entities.NotificationJob.update(job.id, {
            status: 'failed',
            retry_count: retryCount,
            error_message: error.message,
          });
          results.failed++;
        } else {
          await svc.entities.NotificationJob.update(job.id, {
            status: 'retrying',
            retry_count: retryCount,
            error_message: error.message,
            scheduled_time: nextRetryTime.toISOString(),
          });
          results.retrying++;
        }
        results.errors.push({ job_id: job.id, error: error.message });
      }
      results.processed++;
    }

    // ── Update SchoolAIStatus ───────────────────────────────────────
    const statusRecords = await svc.entities.SchoolAIStatus.filter({ school_id });
    if (statusRecords.length) {
      const s = statusRecords[0];
      await svc.entities.SchoolAIStatus.update(s.id, {
        status: 'running',
        last_successful_scan: new Date().toISOString(),
        total_jobs_completed: (s.total_jobs_completed || 0) + results.delivered,
        total_jobs_failed: (s.total_jobs_failed || 0) + results.failed,
      });
    } else {
      await svc.entities.SchoolAIStatus.create({
        school_id,
        school_identifier: config.school_identifier,
        school_name: config.school_name,
        status: 'running',
        last_successful_scan: new Date().toISOString(),
        total_jobs_completed: results.delivered,
        total_jobs_failed: results.failed,
      });
    }

    return Response.json({ success: true, ...results });
  } catch (error) {
    return Response.json({ success: false, error: error.message }, { status: 500 });
  }
}