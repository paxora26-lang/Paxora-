import { createClientFromRequest } from 'npm:@base44/sdk@0.8.40';

// ─────────────────────────────────────────────────────────────────────────
// setupPHCSchool — one-time setup that creates the Palace Height College
// School record and its matching SchoolAIConfig in a single call.
// Returns the new school_id and config_id so the agent can be updated.
// ─────────────────────────────────────────────────────────────────────────

export default async function(req) {
  try {
    const base44 = createClientFromRequest(req);

    // 1. Create the School record
    const school = await base44.asServiceRole.entities.School.create({
      school_name: "Palace Height College",
      school_identifier: "PHC",
      status: "active",
      plan: "plan_b",
      has_branches: false
    });

    const schoolId = school.id || school._id;

    // 2. Create the SchoolAIConfig record — but only if one doesn't already
    //    exist for PHC (dedup by school_identifier to prevent duplicates
    //    if this setup runs more than once or if a config was already
    //    created via init_school with a different school_id format).
    const existing = await base44.asServiceRole.entities.SchoolAIConfig.filter({ school_identifier: 'PHC' });
    if (existing.length) {
      return Response.json({ success: true, school_id: schoolId, config_id: existing[0].id, message: 'Config already exists — skipped creation' });
    }

    const config = await base44.asServiceRole.entities.SchoolAIConfig.create({
      school_id: schoolId,
      school_identifier: "PHC",
      school_name: "Palace Height College",
      plan: "plan_b",
      ai_enabled: true,
      agent_enabled: true,
      attendance_ai: true,
      finance_ai: true,
      sms_enabled: true,
      email_enabled: true,
      timezone: "Africa/Lagos",
      can_read_students: true,
      can_read_attendance: true,
      can_read_finance: true,
      can_read_parents: true,
      can_read_staff: true,
      can_generate_reports: true,
      can_queue_notifications: true,
      can_send_email: true,
      can_send_sms: false,
      can_update_job_status: true,
      retry_limit: 3,
      max_messages_per_batch: 50,
      allowed_sending_start_time: "08:00",
      allowed_sending_end_time: "18:00",
      scan_interval: 60
    });

    const configId = config.id || config._id;

    return Response.json({ success: true, school_id: schoolId, config_id: configId });
  } catch (error) {
    return Response.json({ success: false, error: error.message }, { status: 500 });
  }
}