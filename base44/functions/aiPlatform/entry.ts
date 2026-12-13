import { createClientFromRequest } from 'npm:@base44/sdk@0.8.40';
import {
  isAIPlanEligible,
  isWithinSendingWindow,
  MODULE_TO_JOB_TYPE,
} from '../../shared/aiEnforcement.ts';

// ════════════════════════════════════════════════════════════════════
// AI PLATFORM — Multi-tenant AI job queue, notification queue, and
// configuration management with strict plan enforcement.
//
// SECURITY RULES (enforced in every action):
//   1. AI is ONLY available on Plan B schools (isAIPlanEligible).
//   2. Every job / notification / log is locked to exactly one school_id.
//   3. The AI can NEVER delete schools, students, staff, parents, or
//      results. It can NEVER modify system settings or subscription
//      plans. (See AI_FORBIDDEN_ACTIONS in aiEnforcement.ts.)
//   4. The AI never sends SMS/Email directly — it creates NotificationJob
//      records that the message queue processes within the school's
//      allowed sending window, retry limit, and batch size.
// ════════════════════════════════════════════════════════════════════

// ── Auth: verify school admin via SchoolUser ──────────────────────────
async function verifySchoolAdmin(svc, adminId) {
  if (!adminId) return null;
  try {
    const users = await svc.entities.SchoolUser.filter({ id: adminId });
    if (!users.length) return null;
    if (users[0].role !== 'admin') return null;
    return users[0];
  } catch { return null; }
}

// ── Auth: verify platform admin via PlatformAdmin ─────────────────────
async function verifyPlatformAdmin(svc, email) {
  if (!email) return null;
  try {
    const admins = await svc.entities.PlatformAdmin.filter({ email: (email || '').toLowerCase() });
    if (!admins.length) return null;
    if (admins[0].status !== 'active') return null;
    return admins[0];
  } catch { return null; }
}

// ── Resolve school plan from the admin SchoolUser record ─────────────
async function getSchoolPlan(svc, schoolId) {
  try {
    const admins = await svc.entities.SchoolUser.filter({ role: 'admin', school_id: schoolId });
    return admins[0]?.plan || 'none';
  } catch { return 'none'; }
}

// ── Get or create AI config for a school ──────────────────────────────
// Dedup guards: the School entity's Base44 ID and the UUID used by
// SchoolUser/Student data can differ for the same school. To prevent
// duplicate configs, we check by school_id first, then fall back to
// school_identifier before ever creating a new record.
async function getOrCreateAIConfig(svc, schoolId, schoolIdentifier, schoolName, plan) {
  let configs = await svc.entities.SchoolAIConfig.filter({ school_id: schoolId });
  if (configs.length) return configs[0];

  if (schoolIdentifier) {
    const byIdentifier = await svc.entities.SchoolAIConfig.filter({ school_identifier: schoolIdentifier });
    if (byIdentifier.length) return byIdentifier[0];
  }

  return await svc.entities.SchoolAIConfig.create({
    school_id: schoolId,
    school_identifier: schoolIdentifier || '',
    school_name: schoolName || '',
    plan: plan || 'none',
    ai_enabled: false,
    agent_enabled: false,
  });
}

// ── Get or create AI status for a school ─────────────────────────────
async function getOrCreateAIStatus(svc, schoolId, schoolIdentifier, schoolName) {
  let statuses = await svc.entities.SchoolAIStatus.filter({ school_id: schoolId });
  if (statuses.length) return statuses[0];
  return await svc.entities.SchoolAIStatus.create({
    school_id: schoolId,
    school_identifier: schoolIdentifier || '',
    school_name: schoolName || '',
    status: 'offline',
  });
}

// ── Log an AI action (best-effort, never blocks) ─────────────────────
async function logAIAction(svc, schoolId, schoolName, action, details) {
  try {
    await svc.entities.AILog.create({
      school_id: schoolId,
      school_name: schoolName || '',
      action,
      success: details.success !== false,
      failure_reason: details.failure_reason || null,
      duration_ms: details.duration_ms || 0,
      api_calls: details.api_calls || 0,
      messages_generated: details.messages_generated || 0,
      sms_sent: details.sms_sent || 0,
      emails_sent: details.emails_sent || 0,
      errors: details.errors || null,
      timestamp: new Date().toISOString(),
    });
  } catch { /* logging is best-effort */ }
}

export default async function(req) {
  try {
    const base44 = createClientFromRequest(req);
    const svc = base44.asServiceRole;
    const body = await req.json();
    const { action } = body;

    // ═══ INIT SCHOOL ═══════════════════════════════════════════════════
    // Creates AI config + status for a school. Called when a school is
    // provisioned or from the SuperAdmin AI dashboard's "Initialize" button.
    if (action === 'init_school') {
      const { school_id, school_identifier, school_name, plan, platform_admin_email } = body;
      const admin = await verifyPlatformAdmin(svc, platform_admin_email);
      if (!admin) return Response.json({ error: 'Unauthorized' }, { status: 403 });
      if (!school_id) return Response.json({ error: 'school_id required' }, { status: 400 });

      const config = await getOrCreateAIConfig(svc, school_id, school_identifier, school_name, plan);
      const status = await getOrCreateAIStatus(svc, school_id, school_identifier, school_name);

      // Sync plan + enforce Plan A = AI disabled
      const currentPlan = plan || await getSchoolPlan(svc, school_id);
      if (!isAIPlanEligible(currentPlan) && config.ai_enabled) {
        await svc.entities.SchoolAIConfig.update(config.id, { ai_enabled: false, agent_enabled: false, plan: currentPlan });
        await svc.entities.SchoolAIStatus.update(status.id, { status: 'disabled' });
      } else if (config.plan !== currentPlan) {
        await svc.entities.SchoolAIConfig.update(config.id, { plan: currentPlan });
      }

      return Response.json({ success: true, config, status });
    }

    // ═══ UPDATE CONFIG ═════════════════════════════════════════════════
    // Updates a school's AI configuration. Plan A schools cannot enable AI.
    if (action === 'update_config') {
      const { school_id, config: updates, platform_admin_email } = body;
      const admin = await verifyPlatformAdmin(svc, platform_admin_email);
      if (!admin) return Response.json({ error: 'Unauthorized' }, { status: 403 });
      if (!school_id) return Response.json({ error: 'school_id required' }, { status: 400 });

      const plan = await getSchoolPlan(svc, school_id);
      const configs = await svc.entities.SchoolAIConfig.filter({ school_id });
      if (!configs.length) return Response.json({ error: 'AI config not found. Initialize first.' }, { status: 404 });
      const config = configs[0];

      // Strip immutable tenant fields
      const cleanUpdates = { ...updates };
      delete cleanUpdates.school_id;
      delete cleanUpdates.id;
      delete cleanUpdates.created_date;
      delete cleanUpdates.updated_date;
      delete cleanUpdates.created_by_id;

      // Plan enforcement: Plan A schools cannot enable AI
      if (!isAIPlanEligible(plan)) {
        cleanUpdates.ai_enabled = false;
        cleanUpdates.agent_enabled = false;
      }
      cleanUpdates.plan = plan;

      const updated = await svc.entities.SchoolAIConfig.update(config.id, cleanUpdates);
      return Response.json({ success: true, config: updated });
    }

    // ═══ SET AI STATE (enable / disable / pause / resume) ══════════════
    if (action === 'set_ai_state') {
      const { school_id, state, platform_admin_email } = body;
      const admin = await verifyPlatformAdmin(svc, platform_admin_email);
      if (!admin) return Response.json({ error: 'Unauthorized' }, { status: 403 });
      if (!school_id || !state) return Response.json({ error: 'school_id and state required' }, { status: 400 });

      const plan = await getSchoolPlan(svc, school_id);

      // Plan enforcement: Plan A cannot enable or resume AI
      if (!isAIPlanEligible(plan) && (state === 'enable' || state === 'resume')) {
        return Response.json({ error: 'AI is only available on Plan B. Upgrade the school plan first.' }, { status: 403 });
      }

      const configs = await svc.entities.SchoolAIConfig.filter({ school_id });
      const statuses = await svc.entities.SchoolAIStatus.filter({ school_id });
      if (!configs.length || !statuses.length) {
        return Response.json({ error: 'AI not initialized for this school. Initialize first.' }, { status: 404 });
      }
      const config = configs[0];
      const status = statuses[0];

      switch (state) {
        case 'enable':
          await svc.entities.SchoolAIConfig.update(config.id, { ai_enabled: true, plan });
          await svc.entities.SchoolAIStatus.update(status.id, { status: 'online' });
          break;
        case 'disable':
          await svc.entities.SchoolAIConfig.update(config.id, { ai_enabled: false, agent_enabled: false, plan });
          await svc.entities.SchoolAIStatus.update(status.id, { status: 'disabled' });
          break;
        case 'pause':
          await svc.entities.SchoolAIConfig.update(config.id, { agent_enabled: false, plan });
          await svc.entities.SchoolAIStatus.update(status.id, { status: 'paused' });
          break;
        case 'resume':
          await svc.entities.SchoolAIConfig.update(config.id, { agent_enabled: true, plan });
          await svc.entities.SchoolAIStatus.update(status.id, { status: 'online' });
          break;
        default:
          return Response.json({ error: 'Invalid state. Use: enable, disable, pause, resume' }, { status: 400 });
      }

      await logAIAction(svc, school_id, config.school_name, `ai_${state}`, { success: true });
      return Response.json({ success: true, state });
    }

    // ═══ CREATE JOB ════════════════════════════════════════════════════
    // Creates an AI job in the queue. Plan enforcement: only Plan B with
    // AI enabled can create jobs. This is the ONLY way AI work enters the
    // system — the AI never runs tasks directly.
    if (action === 'create_job') {
      const { job_type, priority, scheduled_time, payload, branch_id, platform_admin_email, admin_user_id } = body;

      // Auth: platform admin or school admin
      let schoolId = body.school_id;
      if (platform_admin_email) {
        const admin = await verifyPlatformAdmin(svc, platform_admin_email);
        if (!admin) return Response.json({ error: 'Unauthorized' }, { status: 403 });
      } else if (admin_user_id) {
        const admin = await verifySchoolAdmin(svc, admin_user_id);
        if (!admin) return Response.json({ error: 'Unauthorized' }, { status: 403 });
        schoolId = admin.school_id;
      } else {
        return Response.json({ error: 'Unauthorized' }, { status: 403 });
      }
      if (!schoolId || !job_type) return Response.json({ error: 'school_id and job_type required' }, { status: 400 });

      // Plan enforcement
      const plan = await getSchoolPlan(svc, schoolId);
      if (!isAIPlanEligible(plan)) {
        return Response.json({ error: 'AI jobs can only be created for Plan B schools' }, { status: 403 });
      }

      // AI must be enabled
      const configs = await svc.entities.SchoolAIConfig.filter({ school_id: schoolId });
      if (!configs.length || !configs[0].ai_enabled) {
        return Response.json({ error: 'AI is not enabled for this school' }, { status: 403 });
      }

      const now = new Date().toISOString();
      const job = await svc.entities.AIJob.create({
        school_id: schoolId,
        branch_id: branch_id || null,
        job_type,
        priority: priority || 5,
        status: 'pending',
        created_time: now,
        scheduled_time: scheduled_time || now,
        retry_count: 0,
        payload: payload || {},
      });

      return Response.json({ success: true, job });
    }

    // ═══ RETRY JOB ════════════════════════════════════════════════════
    if (action === 'retry_job') {
      const { job_id, platform_admin_email } = body;
      const admin = await verifyPlatformAdmin(svc, platform_admin_email);
      if (!admin) return Response.json({ error: 'Unauthorized' }, { status: 403 });

      const jobs = await svc.entities.AIJob.filter({ id: job_id });
      if (!jobs.length) return Response.json({ error: 'Job not found' }, { status: 404 });
      const job = jobs[0];

      // Plan enforcement
      const plan = await getSchoolPlan(svc, job.school_id);
      if (!isAIPlanEligible(plan)) {
        return Response.json({ error: 'AI jobs can only be retried for Plan B schools' }, { status: 403 });
      }

      const updated = await svc.entities.AIJob.update(job.id, {
        status: 'pending',
        scheduled_time: new Date().toISOString(),
        error_message: null,
      });

      return Response.json({ success: true, job: updated });
    }

    // ═══ CANCEL JOB ════════════════════════════════════════════════════
    if (action === 'cancel_job') {
      const { job_id, platform_admin_email } = body;
      const admin = await verifyPlatformAdmin(svc, platform_admin_email);
      if (!admin) return Response.json({ error: 'Unauthorized' }, { status: 403 });

      const jobs = await svc.entities.AIJob.filter({ id: job_id });
      if (!jobs.length) return Response.json({ error: 'Job not found' }, { status: 404 });
      const job = jobs[0];

      if (job.status === 'completed' || job.status === 'cancelled') {
        return Response.json({ error: `Cannot cancel a ${job.status} job` }, { status: 400 });
      }

      const updated = await svc.entities.AIJob.update(job.id, {
        status: 'cancelled',
        completed_time: new Date().toISOString(),
      });

      return Response.json({ success: true, job: updated });
    }

    // ═══ FORCE SCAN ════════════════════════════════════════════════════
    // Creates immediate jobs for all enabled AI modules. Used by the
    // SuperAdmin "Force Manual Scan" button.
    if (action === 'force_scan') {
      const { school_id, platform_admin_email } = body;
      const admin = await verifyPlatformAdmin(svc, platform_admin_email);
      if (!admin) return Response.json({ error: 'Unauthorized' }, { status: 403 });
      if (!school_id) return Response.json({ error: 'school_id required' }, { status: 400 });

      const plan = await getSchoolPlan(svc, school_id);
      if (!isAIPlanEligible(plan)) {
        return Response.json({ error: 'AI scans can only be forced for Plan B schools' }, { status: 403 });
      }

      const configs = await svc.entities.SchoolAIConfig.filter({ school_id });
      if (!configs.length) return Response.json({ error: 'AI not initialized' }, { status: 404 });
      const config = configs[0];
      if (!config.ai_enabled) {
        return Response.json({ error: 'AI is not enabled for this school' }, { status: 403 });
      }

      const now = new Date().toISOString();
      const createdJobs = [];

      for (const [moduleFlag, jobType] of Object.entries(MODULE_TO_JOB_TYPE)) {
        if (config[moduleFlag]) {
          const job = await svc.entities.AIJob.create({
            school_id,
            job_type: jobType,
            priority: 1,
            status: 'pending',
            created_time: now,
            scheduled_time: now,
            retry_count: 0,
            payload: { manual: true, triggered_by: platform_admin_email },
          });
          createdJobs.push(job);
        }
      }

      // Update status to running + last_scan
      const statuses = await svc.entities.SchoolAIStatus.filter({ school_id });
      if (statuses.length) {
        await svc.entities.SchoolAIStatus.update(statuses[0].id, { status: 'running', last_scan: now });
      }

      await logAIAction(svc, school_id, config.school_name, 'force_scan', {
        success: true,
        messages_generated: createdJobs.length,
      });

      return Response.json({ success: true, jobs: createdJobs, count: createdJobs.length });
    }

    // ═══ CREATE NOTIFICATION ═══════════════════════════════════════════
    // Creates a notification job in the message queue. The AI NEVER sends
    // messages directly — it queues them here, and the process_notifications
    // action delivers them within the school's sending window and limits.
    if (action === 'create_notification') {
      const { notification_type, channel, recipient, recipient_name, recipient_role,
              subject, body: msgBody, priority, scheduled_time, branch_id,
              related_job_id, platform_admin_email, admin_user_id } = body;

      let schoolId = body.school_id;
      if (platform_admin_email) {
        const admin = await verifyPlatformAdmin(svc, platform_admin_email);
        if (!admin) return Response.json({ error: 'Unauthorized' }, { status: 403 });
      } else if (admin_user_id) {
        const admin = await verifySchoolAdmin(svc, admin_user_id);
        if (!admin) return Response.json({ error: 'Unauthorized' }, { status: 403 });
        schoolId = admin.school_id;
      } else {
        return Response.json({ error: 'Unauthorized' }, { status: 403 });
      }

      if (!schoolId || !notification_type || !channel || !recipient) {
        return Response.json({ error: 'school_id, notification_type, channel, and recipient are required' }, { status: 400 });
      }

      // Plan enforcement
      const plan = await getSchoolPlan(svc, schoolId);
      if (!isAIPlanEligible(plan)) {
        return Response.json({ error: 'Notifications can only be created for Plan B schools' }, { status: 403 });
      }

      const job = await svc.entities.NotificationJob.create({
        school_id: schoolId,
        branch_id: branch_id || null,
        notification_type,
        channel,
        recipient,
        recipient_name: recipient_name || '',
        recipient_role: recipient_role || null,
        subject: subject || '',
        body: msgBody || '',
        status: 'pending',
        priority: priority || 5,
        scheduled_time: scheduled_time || new Date().toISOString(),
        retry_count: 0,
        related_job_id: related_job_id || null,
      });

      return Response.json({ success: true, notification: job });
    }

    // ═══ PROCESS NOTIFICATIONS ═════════════════════════════════════════
    // Processes the pending notification queue for a school. Respects:
    //   - Allowed sending time window
    //   - Retry limit (notifications exceeding it are marked 'failed')
    //   - Batch size (max_messages_per_batch per run)
    // Email is sent via the built-in SendEmail integration.
    // SMS/WhatsApp will be sent via Termii when that integration is
    // configured — until then, SMS jobs are marked 'failed' with a clear
    // message so the queue doesn't silently swallow them.
    if (action === 'process_notifications') {
      const { school_id, platform_admin_email } = body;
      const admin = await verifyPlatformAdmin(svc, platform_admin_email);
      if (!admin) return Response.json({ error: 'Unauthorized' }, { status: 403 });
      if (!school_id) return Response.json({ error: 'school_id required' }, { status: 400 });

      // Plan enforcement
      const plan = await getSchoolPlan(svc, school_id);
      if (!isAIPlanEligible(plan)) {
        return Response.json({ error: 'Notifications can only be processed for Plan B schools' }, { status: 403 });
      }

      // Get AI config for sending window, retry limit, batch size
      const configs = await svc.entities.SchoolAIConfig.filter({ school_id });
      if (!configs.length) return Response.json({ error: 'AI config not found' }, { status: 404 });
      const config = configs[0];

      // Check sending window
      if (!isWithinSendingWindow(config.allowed_sending_start_time, config.allowed_sending_end_time)) {
        return Response.json({
          success: true,
          skipped: true,
          reason: 'Outside allowed sending window',
          window: { start: config.allowed_sending_start_time, end: config.allowed_sending_end_time },
        });
      }

      const batchSize = config.max_messages_per_batch || 50;
      const retryLimit = config.retry_limit || 3;

      // Get pending + retrying notifications up to batch size
      const pending = await svc.entities.NotificationJob.filter({ school_id, status: 'pending' }, 'priority', batchSize, 0);
      const retrying = await svc.entities.NotificationJob.filter({ school_id, status: 'retrying' }, 'priority', batchSize, 0);
      const queue = [...pending, ...retrying];

      let sent = 0, failed = 0, retried = 0;

      for (const notif of queue) {
        // Check retry limit
        if (notif.retry_count >= retryLimit) {
          await svc.entities.NotificationJob.update(notif.id, {
            status: 'failed',
            error_message: 'Max retries exceeded',
          });
          failed++;
          continue;
        }

        // Mark as sending
        await svc.entities.NotificationJob.update(notif.id, {
          status: 'sending',
          sent_time: new Date().toISOString(),
        });

        try {
          if (notif.channel === 'email' && config.email_enabled) {
            await svc.integrations.Core.SendEmail({
              to: notif.recipient,
              subject: notif.subject || notif.notification_type,
              body: notif.body,
            });
            await svc.entities.NotificationJob.update(notif.id, { status: 'delivered' });
            sent++;
          } else if (notif.channel === 'sms' || notif.channel === 'whatsapp') {
            // Termii integration not yet configured. When it is, this is
            // where the SMS/WhatsApp send call goes. Until then, mark as
            // failed so the queue is transparent.
            if (!config.sms_enabled && !config.whatsapp_enabled) {
              await svc.entities.NotificationJob.update(notif.id, {
                status: 'failed',
                error_message: 'SMS/WhatsApp not enabled for this school',
              });
              failed++;
            } else {
              await svc.entities.NotificationJob.update(notif.id, {
                status: 'failed',
                error_message: 'SMS provider (Termii) not configured',
                retry_count: notif.retry_count + 1,
              });
              failed++;
            }
          } else {
            await svc.entities.NotificationJob.update(notif.id, {
              status: 'failed',
              error_message: 'Unknown or disabled channel',
            });
            failed++;
          }
        } catch (err) {
          await svc.entities.NotificationJob.update(notif.id, {
            status: 'retrying',
            error_message: (err && err.message) || 'Send failed',
            retry_count: notif.retry_count + 1,
          });
          retried++;
        }
      }

      await logAIAction(svc, school_id, config.school_name, 'process_notifications', {
        success: true,
        messages_generated: queue.length,
        emails_sent: sent,
        sms_sent: 0,
      });

      return Response.json({ success: true, processed: queue.length, sent, failed, retried });
    }

    // ═══ ACTIVATE AGENT ══════════════════════════════════════════════
    // Links a school to the shared school_messenger SuperAgent and marks
    // the agent as active for that school. The SuperAdmin then connects
    // Gmail on the agent's Plugins tab; the agent writes gmail_connected
    // back to SchoolAIConfig after connecting.
    if (action === 'activate_agent') {
      const { school_id, platform_admin_email, agent_name } = body;
      const admin = await verifyPlatformAdmin(svc, platform_admin_email);
      if (!admin) return Response.json({ error: 'Unauthorized' }, { status: 403 });
      if (!school_id) return Response.json({ error: 'school_id required' }, { status: 400 });
      if (!agent_name) return Response.json({ error: 'agent_name required (the cloned agent slug)' }, { status: 400 });

      const plan = await getSchoolPlan(svc, school_id);
      if (!isAIPlanEligible(plan)) {
        return Response.json({ error: 'Agents can only be activated for Plan B schools' }, { status: 403 });
      }

      let configs = await svc.entities.SchoolAIConfig.filter({ school_id });
      if (!configs.length) {
        return Response.json({ error: 'AI not initialized for this school. Initialize first.' }, { status: 404 });
      }
      const config = configs[0];

      const updated = await svc.entities.SchoolAIConfig.update(config.id, {
        agent_enabled: true,
        agent_name,
        agent_id: agent_name,
      });

      await logAIAction(svc, school_id, config.school_name, 'activate_agent', { success: true });
      return Response.json({ success: true, config: updated });
    }

    // ═══ DEACTIVATE AGENT ═════════════════════════════════════════════
    if (action === 'deactivate_agent') {
      const { school_id, platform_admin_email } = body;
      const admin = await verifyPlatformAdmin(svc, platform_admin_email);
      if (!admin) return Response.json({ error: 'Unauthorized' }, { status: 403 });
      if (!school_id) return Response.json({ error: 'school_id required' }, { status: 400 });

      const configs = await svc.entities.SchoolAIConfig.filter({ school_id });
      if (!configs.length) return Response.json({ error: 'AI config not found' }, { status: 404 });

      const updated = await svc.entities.SchoolAIConfig.update(configs[0].id, {
        agent_enabled: false,
      });

      await logAIAction(svc, school_id, configs[0].school_name, 'deactivate_agent', { success: true });
      return Response.json({ success: true, config: updated });
    }

    // ═══ UNKNOWN ACTION ═══════════════════════════════════════════════
    return Response.json({ error: `Unknown action: ${action}` }, { status: 400 });

  } catch (error) {
    return Response.json({ error: error.message || 'Internal server error' }, { status: 500 });
  }
}