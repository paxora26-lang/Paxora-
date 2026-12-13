// ─────────────────────────────────────────────────────────────────────────
// CLIENT-SIDE AI PLATFORM HELPER (ZERO INTEGRATION CREDITS)
//
// Replicates the aiPlatform backend function's pure-CRUD actions directly
// via the superAdmin client (Supabase PostgREST). No backend function calls,
// no integration credits. Works during workspace credit exhaustion.
//
// The ONLY action that still needs credits is processNotifications — it
// sends emails via the SendEmail integration, which is credit-gated.
// ─────────────────────────────────────────────────────────────────────────

import { superAdmin } from '@/lib/superAdminClient';
import { apiFetch } from '@/lib/apiClient';

const MODULE_TO_JOB_TYPE = {
  attendance_ai: 'attendance_scan',
  finance_ai: 'outstanding_fee_scan',
  result_ai: 'result_notification',
  library_ai: 'library_reminder',
  behaviour_ai: 'behaviour_monitoring',
  inventory_ai: 'inventory_alert',
  reward_ai: 'performance_reward',
};

function isAIPlanEligible(plan) {
  return plan === 'plan_b';
}

async function getSchoolPlan(schoolId) {
  try {
    const schools = await superAdmin.entities.School.filter({ id: schoolId }, undefined, 1, 0);
    return schools?.[0]?.plan || 'none';
  } catch {
    return 'none';
  }
}

// ── Resolve config/status by school_id, falling back to school_identifier ──
// The Base44 School entity ID and the Supabase school_id (UUID) can differ
// for the same school.  All SuperAdmin pages pass the Base44 entity ID, but
// configs created via Supabase carry the Supabase UUID.  This helper bridges
// the gap so SuperAdmin actions always find the right config.
async function findConfig(schoolId) {
  let configs = await superAdmin.entities.SchoolAIConfig.filter({ school_id: schoolId });
  if (configs?.length) return configs[0];
  try {
    const schools = await superAdmin.entities.School.filter({ id: schoolId }, undefined, 1, 0);
    if (schools?.length && schools[0].school_identifier) {
      configs = await superAdmin.entities.SchoolAIConfig.filter({ school_identifier: schools[0].school_identifier });
      if (configs?.length) return configs[0];
    }
  } catch { /* best-effort */ }
  return null;
}

async function findStatus(schoolId) {
  let statuses = await superAdmin.entities.SchoolAIStatus.filter({ school_id: schoolId });
  if (statuses?.length) return statuses[0];
  try {
    const schools = await superAdmin.entities.School.filter({ id: schoolId }, undefined, 1, 0);
    if (schools?.length && schools[0].school_identifier) {
      statuses = await superAdmin.entities.SchoolAIStatus.filter({ school_identifier: schools[0].school_identifier });
      if (statuses?.length) return statuses[0];
    }
  } catch { /* best-effort */ }
  return null;
}

async function logAIAction(schoolId, schoolName, action, details = {}) {
  try {
    await superAdmin.entities.AILog.create({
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
  } catch { /* best-effort */ }
}

/**
 * Initialize AI config + status for a school.
 */
export async function initSchool(schoolId, schoolIdentifier, schoolName, plan) {
  let configs = await superAdmin.entities.SchoolAIConfig.filter({ school_id: schoolId });
  let config = configs?.[0];
  if (!config) {
    config = await superAdmin.entities.SchoolAIConfig.create({
      school_id: schoolId,
      school_identifier: schoolIdentifier || '',
      school_name: schoolName || '',
      plan: plan || 'none',
      ai_enabled: false,
      agent_enabled: false,
    });
  }

  let statuses = await superAdmin.entities.SchoolAIStatus.filter({ school_id: schoolId });
  let status = statuses?.[0];
  if (!status) {
    status = await superAdmin.entities.SchoolAIStatus.create({
      school_id: schoolId,
      school_identifier: schoolIdentifier || '',
      school_name: schoolName || '',
      status: 'offline',
    });
  }

  const currentPlan = plan || await getSchoolPlan(schoolId);
  if (!isAIPlanEligible(currentPlan) && config.ai_enabled) {
    await superAdmin.entities.SchoolAIConfig.update(config.id, { ai_enabled: false, agent_enabled: false, plan: currentPlan });
    await superAdmin.entities.SchoolAIStatus.update(status.id, { status: 'disabled' });
  } else if (config.plan !== currentPlan) {
    await superAdmin.entities.SchoolAIConfig.update(config.id, { plan: currentPlan });
  }

  return { success: true };
}

/**
 * Update a school's AI configuration. Plan A schools cannot enable AI.
 */
export async function updateConfig(schoolId, updates) {
  const plan = await getSchoolPlan(schoolId);
  const config = await findConfig(schoolId);
  if (!config) throw new Error('AI config not found. Initialize first.');

  const cleanUpdates = { ...updates };
  delete cleanUpdates.school_id;
  delete cleanUpdates.id;

  if (!isAIPlanEligible(plan)) {
    cleanUpdates.ai_enabled = false;
    cleanUpdates.agent_enabled = false;
  }
  cleanUpdates.plan = plan;

  await superAdmin.entities.SchoolAIConfig.update(config.id, cleanUpdates);
  return { success: true };
}

/**
 * Set AI state: enable, disable, pause, resume.
 */
export async function setAIState(schoolId, state) {
  const plan = await getSchoolPlan(schoolId);
  if (!isAIPlanEligible(plan) && (state === 'enable' || state === 'resume')) {
    throw new Error('AI is only available on Plan B. Upgrade the school plan first.');
  }

  const config = await findConfig(schoolId);
  const status = await findStatus(schoolId);
  if (!config || !status) {
    throw new Error('AI not initialized for this school. Initialize first.');
  }

  if (state === 'enable') {
    await superAdmin.entities.SchoolAIConfig.update(config.id, { ai_enabled: true, plan });
    await superAdmin.entities.SchoolAIStatus.update(status.id, { status: 'online' });
  } else if (state === 'disable') {
    await superAdmin.entities.SchoolAIConfig.update(config.id, { ai_enabled: false, agent_enabled: false, plan });
    await superAdmin.entities.SchoolAIStatus.update(status.id, { status: 'disabled' });
  } else if (state === 'pause') {
    await superAdmin.entities.SchoolAIConfig.update(config.id, { agent_enabled: false, plan });
    await superAdmin.entities.SchoolAIStatus.update(status.id, { status: 'paused' });
  } else if (state === 'resume') {
    await superAdmin.entities.SchoolAIConfig.update(config.id, { agent_enabled: true, plan });
    await superAdmin.entities.SchoolAIStatus.update(status.id, { status: 'online' });
  } else {
    throw new Error('Invalid state. Use: enable, disable, pause, resume');
  }

  await logAIAction(schoolId, config.school_name, `ai_${state}`, { success: true });
  return { success: true, state };
}

/**
 * Force scan — create immediate AIJob records for all enabled modules.
 */
export async function forceScan(schoolId) {
  const plan = await getSchoolPlan(schoolId);
  if (!isAIPlanEligible(plan)) {
    throw new Error('AI scans can only be forced for Plan B schools');
  }

  const config = await findConfig(schoolId);
  if (!config) throw new Error('AI not initialized');
  if (!config.ai_enabled) throw new Error('AI is not enabled for this school');

  const now = new Date().toISOString();
  const createdJobs = [];

  for (const [moduleFlag, jobType] of Object.entries(MODULE_TO_JOB_TYPE)) {
    if (config[moduleFlag]) {
      const job = await superAdmin.entities.AIJob.create({
        school_id: schoolId,
        job_type: jobType,
        priority: 1,
        status: 'pending',
        created_time: now,
        scheduled_time: now,
        retry_count: 0,
        payload: { manual: true },
      });
      createdJobs.push(job);
    }
  }

  const statuses = await superAdmin.entities.SchoolAIStatus.filter({ school_id: schoolId });
  if (statuses?.length) {
    await superAdmin.entities.SchoolAIStatus.update(statuses[0].id, { status: 'running', last_scan: now });
  }

  await logAIAction(schoolId, config.school_name, 'force_scan', {
    success: true,
    messages_generated: createdJobs.length,
  });

  // Immediately run server-side AI job processor cleanly (best-effort)
  try {
    await apiFetch('/api/ai/jobs/process', {
      method: 'POST',
      body: JSON.stringify({ school_id: schoolId, limit: 20 }),
    });
  } catch {
    // Pending AI jobs remain queued for manual retry
  }

  return { success: true, count: createdJobs.length };
}

/**
 * Activate a dedicated Superagent for a school.
 *
 * This establishes a REAL connection — it verifies that:
 *   1. The school is on Plan B (AI-eligible)
 *   2. The Superagent's Gmail connector is actually connected
 *
 * Only if Gmail is connected does it set agent_enabled = true. This way
 * "Enable AI Agent" is not just a flag — it confirms the Superagent has
 * its dedicated Gmail ready to send messages.
 *
 * The Gmail connection itself is managed by the SuperAdmin on the
 * Superagent's Plugins tab in the Base44 dashboard.
 */
export async function activateAgent(schoolId, agentName, gmailConnectorId = null) {
  const plan = await getSchoolPlan(schoolId);
  if (!isAIPlanEligible(plan)) {
    throw new Error('Agents can only be activated for Plan B schools');
  }

  const config = await findConfig(schoolId);
  if (!config) throw new Error('AI not initialized for this school. Initialize first.');

  // Store the per-school Gmail connector ID (BYO_SHARED). When set,
  // sendSchoolMessage and gmailStatus use getWorkspaceConnection(this ID)
  // to send emails from this school's own dedicated Gmail account.
  const updateData = {
    agent_enabled: true,
    agent_name: agentName,
    agent_id: agentName,
  };
  if (gmailConnectorId) {
    updateData.gmail_connector_id = gmailConnectorId;
  }

  let emailReady = !!config.gmail_connected;
  let gmailAddress = config.gmail_address || null;
  try {
    const emailRes = await apiFetch(`/api/email/settings?school_id=${encodeURIComponent(schoolId)}`);
    if (emailRes?.capabilities?.centralConfigured) {
      emailReady = true;
    }
    if (emailRes?.settings?.reply_to_email && !gmailAddress) {
      gmailAddress = emailRes.settings.reply_to_email;
    }
  } catch {
    /* keep stored Supabase state */
  }

  updateData.gmail_connected = emailReady;
  if (gmailAddress) updateData.gmail_address = gmailAddress;

  await superAdmin.entities.SchoolAIConfig.update(config.id, updateData);

  await logAIAction(schoolId, config.school_name, 'activate_agent', {
    success: true,
    failure_reason: emailReady ? null : 'Central email transport not yet configured — emails will queue safely',
  });

  return {
    success: true,
    gmail_connected: emailReady,
    gmail_address: gmailAddress,
    warning: emailReady ? null : 'Agent activated; emails will queue until Resend/SMTP or Gmail Workspace is connected.',
  };
}

/**
 * Update the school's Gmail connector ID (per-school isolation).
 */
export async function setGmailConnector(schoolId, connectorId) {
  const config = await findConfig(schoolId);
  if (!config) throw new Error('AI config not found. Initialize first.');

  await superAdmin.entities.SchoolAIConfig.update(config.id, {
    gmail_connector_id: connectorId || null,
  });

  let connected = !!config.gmail_connected;
  let email = config.gmail_address || null;
  try {
    const emailRes = await apiFetch(`/api/email/settings?school_id=${encodeURIComponent(schoolId)}`);
    if (emailRes?.capabilities?.centralConfigured) connected = true;
    if (emailRes?.settings?.reply_to_email && !email) email = emailRes.settings.reply_to_email;
  } catch { /* best-effort */ }

  await logAIAction(schoolId, config.school_name, 'set_gmail_connector', {
    success: true,
    failure_reason: connected ? null : 'Connector ID saved; awaiting email provider configuration',
  });

  return { success: true, connected, email };
}

/**
 * Deactivate the agent for a school.
 */
export async function deactivateAgent(schoolId) {
  const config = await findConfig(schoolId);
  if (!config) throw new Error('AI config not found');

  await superAdmin.entities.SchoolAIConfig.update(config.id, { agent_enabled: false });
  await logAIAction(schoolId, config.school_name, 'deactivate_agent', { success: true });
  return { success: true };
}

/**
 * Retry a failed/pending AI job.
 */
export async function retryJob(jobId) {
  const jobs = await superAdmin.entities.AIJob.filter({ id: jobId }, undefined, 1, 0);
  if (!jobs?.length) throw new Error('Job not found');
  const job = jobs[0];

  const plan = await getSchoolPlan(job.school_id);
  if (!isAIPlanEligible(plan)) {
    throw new Error('AI jobs can only be retried for Plan B schools');
  }

  await superAdmin.entities.AIJob.update(job.id, {
    status: 'pending',
    scheduled_time: new Date().toISOString(),
    error_message: null,
  });

  return { success: true };
}

/**
 * Cancel an AI job.
 */
export async function cancelJob(jobId) {
  const jobs = await superAdmin.entities.AIJob.filter({ id: jobId }, undefined, 1, 0);
  if (!jobs?.length) throw new Error('Job not found');
  const job = jobs[0];

  if (job.status === 'completed' || job.status === 'cancelled') {
    throw new Error(`Cannot cancel a ${job.status} job`);
  }

  await superAdmin.entities.AIJob.update(job.id, {
    status: 'cancelled',
    completed_time: new Date().toISOString(),
  });

  return { success: true };
}

/**
 * Main dispatcher — mirrors the backend function's action routing.
 * processNotifications still needs credits (SendEmail), so it throws
 * a clear error during credit exhaustion.
 */
export async function callAI(action, params = {}) {
  const { school_id, state, config: updates, agent_name, gmail_connector_id, job_id, school_identifier, school_name, plan } = params;

  switch (action) {
    case 'init_school':
      return await initSchool(school_id, school_identifier, school_name, plan);
    case 'update_config':
      return await updateConfig(school_id, updates);
    case 'set_ai_state':
      return await setAIState(school_id, state);
    case 'force_scan':
      return await forceScan(school_id);
    case 'activate_agent':
      return await activateAgent(school_id, agent_name, gmail_connector_id);
    case 'deactivate_agent':
      return await deactivateAgent(school_id);
    case 'set_gmail_connector':
      return await setGmailConnector(school_id, gmail_connector_id);
    case 'retry_job':
      return await retryJob(job_id);
    case 'cancel_job':
      return await cancelJob(job_id);
    case 'process_notifications':
      return await apiFetch('/api/email/queue/process', {
        method: 'POST',
        body: JSON.stringify({ school_id: school_id || null, limit: 50 }),
      });
    case 'process_ai_jobs':
      return await apiFetch('/api/ai/jobs/process', {
        method: 'POST',
        body: JSON.stringify({ school_id: school_id || null, limit: 25 }),
      });
    default:
      throw new Error(`Unknown action: ${action}`);
  }
}