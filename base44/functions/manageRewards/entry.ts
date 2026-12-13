import { createClientFromRequest } from 'npm:@base44/sdk@0.8.38';
import { waitUntil } from "base44:runtime";
import { syncToSupabase } from "../../shared/supabaseSync.ts";

const TASK_NAMES = {
  daily_login: 'Daily Login',
  attendance_submitted: 'Attendance Submitted',
  lesson_note_uploaded: 'Lesson Note Uploaded',
  assignment_uploaded: 'Assignment Uploaded',
  student_result_uploaded: 'Student Result Uploaded',
  weekly_report_submitted: 'Weekly Report Submitted',
  announcement_read: 'Announcement Read',
  training_completed: 'Training Completed',
  admin_bonus: 'Administrator Bonus',
};

function monthKey(dateStr) {
  return dateStr ? dateStr.substring(0, 7) : new Date().toISOString().substring(0, 7);
}

// Multi-tenant safety: the SchoolUser record carries school_id.  Every
// create / read in this function is scoped by the acting user's school_id
// so one school can never touch or read another school's reward data.
async function verifyAdmin(svc, adminId) {
  if (!adminId) return null;
  try {
    const users = await svc.entities.SchoolUser.filter({ id: adminId });
    if (!users.length) return null;
    if (users[0].role !== 'admin') return null;
    return users[0];
  } catch { return null; }
}

async function verifyStaff(svc, staffId) {
  if (!staffId) return null;
  try {
    const users = await svc.entities.SchoolUser.filter({ id: staffId });
    if (!users.length) return null;
    if (users[0].account_status === 'suspended' || users[0].account_status === 'disabled') return null;
    return users[0];
  } catch { return null; }
}

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const svc = base44.asServiceRole;

    // Try platform auth, but fall back to SchoolUser verification (custom auth system)
    let platformUser = null;
    try { platformUser = await base44.auth.me(); } catch { /* custom school auth */ }

    const body = await req.json();
    const { action } = body;

    // ── AWARD POINTS (teacher-initiated) ──
    if (action === 'award') {
      const { staff_user_id, staff_name, task_type, reference_id, task_date } = body;
      if (!staff_user_id || !task_type || !task_date) {
        return Response.json({ error: 'Missing required fields' }, { status: 400 });
      }

      const staffUser = await verifyStaff(svc, staff_user_id);
      if (!staffUser) {
        return Response.json({ error: 'Invalid or inactive staff account' }, { status: 403 });
      }
      const schoolId = staffUser.school_id;

      // Load THIS school's reward configuration (scoped by school_id).
      // If none exists yet, auto-seed a default config so rewards work
      // from day one — before the admin ever visits Reward Settings.
      let configs = await svc.entities.RewardConfig.filter({ school_id: schoolId });
      if (!configs.length) {
        await svc.entities.RewardConfig.create({
          school_id: schoolId,
          enabled: true,
          max_monthly_bonus: 500,
          task_points: {
            daily_login: 2, attendance_submitted: 5, lesson_note_uploaded: 10,
            assignment_uploaded: 10, student_result_uploaded: 20,
            weekly_report_submitted: 15, announcement_read: 2, training_completed: 25,
          },
          tasks_enabled: {
            daily_login: true, attendance_submitted: true, lesson_note_uploaded: true,
            assignment_uploaded: true, student_result_uploaded: true,
            weekly_report_submitted: true, announcement_read: true, training_completed: true,
          },
          bonus_levels: [
            { min_points: 0, max_points: 299, amount: 0 },
            { min_points: 300, max_points: 499, amount: 100 },
            { min_points: 500, max_points: 699, amount: 250 },
            { min_points: 700, max_points: 899, amount: 400 },
            { min_points: 900, max_points: 999999, amount: 500 },
          ],
        });
        configs = await svc.entities.RewardConfig.filter({ school_id: schoolId });
      }
      const cfg = configs[0];
      if (!cfg.enabled) {
        return Response.json({ success: false, reason: 'rewards_disabled' });
      }
      if (!cfg.tasks_enabled || !cfg.tasks_enabled[task_type]) {
        return Response.json({ success: false, reason: 'task_disabled' });
      }

      // Duplicate prevention: same staff + task + reference_id (within this school)
      const refId = reference_id || `${task_type}_${task_date}`;
      const existing = await svc.entities.PerformanceActivity.filter({
        staff_user_id, task_type, reference_id: refId, school_id: schoolId,
      });
      if (existing.length > 0) {
        return Response.json({ success: false, already_awarded: true });
      }

      const points = (cfg.task_points && cfg.task_points[task_type]) || 0;
      const mk = monthKey(task_date);
      const taskName = TASK_NAMES[task_type] || task_type;
      const displayName = staff_name || staffUser.full_name || '';

      // Record the activity
      const activity = await svc.entities.PerformanceActivity.create({
        school_id: schoolId,
        staff_user_id,
        staff_name: displayName,
        task_type,
        task_name: taskName,
        reference_id: refId,
        points,
        task_date,
        month_key: mk,
        status: 'completed',
      });
      waitUntil(syncToSupabase('PerformanceActivity', 'insert', activity));

      // Log the point transaction
      const pointLog = await svc.entities.PointLog.create({
        school_id: schoolId,
        staff_user_id,
        staff_name: displayName,
        action_type: 'award',
        task_type,
        points,
        reason: taskName,
        performed_by: platformUser?.id || staff_user_id,
        performed_by_name: platformUser?.full_name || displayName,
        month_key: mk,
      });
      waitUntil(syncToSupabase('PointLog', 'insert', pointLog));

      return Response.json({ success: true, points, task_name: taskName });
    }

    // ── ADMIN ADJUST POINTS (add or deduct) ──
    if (action === 'admin_adjust') {
      const admin = await verifyAdmin(svc, body.admin_user_id);
      if (!admin) {
        return Response.json({ error: 'Admin access required' }, { status: 403 });
      }
      const schoolId = admin.school_id;

      const { staff_user_id, staff_name, points, reason, adjust_type } = body;
      if (!staff_user_id || points === undefined) {
        return Response.json({ error: 'Missing required fields' }, { status: 400 });
      }

      const signedPoints = adjust_type === 'deduct' ? -Math.abs(Number(points)) : Math.abs(Number(points));
      const today = new Date().toISOString().split('T')[0];
      const mk = monthKey(today);
      const actionType = adjust_type === 'deduct' ? 'admin_deduct' : 'admin_add';
      const reasonText = reason || (adjust_type === 'deduct' ? 'Admin deduction' : 'Admin bonus');

      await svc.entities.PointLog.create({
        school_id: schoolId,
        staff_user_id,
        staff_name: staff_name || '',
        action_type: actionType,
        task_type: 'admin_bonus',
        points: signedPoints,
        reason: reasonText,
        performed_by: body.admin_user_id,
        performed_by_name: admin.full_name,
        month_key: mk,
      });

      await svc.entities.AdminActionLog.create({
        school_id: schoolId,
        admin_user_id: body.admin_user_id,
        admin_name: admin.full_name,
        action: adjust_type === 'deduct' ? 'deduct_points' : 'add_points',
        target_staff_id: staff_user_id,
        target_staff_name: staff_name || '',
        details: reasonText,
        points: signedPoints,
      });

      return Response.json({ success: true, points: signedPoints });
    }

    // ── RESET MONTHLY POINTS ──
    if (action === 'reset_monthly') {
      const admin = await verifyAdmin(svc, body.admin_user_id);
      if (!admin) {
        return Response.json({ error: 'Admin access required' }, { status: 403 });
      }
      const schoolId = admin.school_id;

      const { staff_user_id, staff_name, month_key } = body;
      const mk = month_key || monthKey(new Date().toISOString());

      // Sum current month points (scoped by school)
      const logs = await svc.entities.PointLog.filter({ staff_user_id, month_key: mk, school_id: schoolId });
      const total = logs.reduce((sum, l) => sum + (l.points || 0), 0);

      if (total !== 0) {
        await svc.entities.PointLog.create({
          school_id: schoolId,
          staff_user_id,
          staff_name: staff_name || '',
          action_type: 'reset',
          task_type: 'monthly_reset',
          points: -total,
          reason: `Monthly reset for ${mk}`,
          performed_by: body.admin_user_id,
          performed_by_name: admin.full_name,
          month_key: mk,
        });
      }

      await svc.entities.AdminActionLog.create({
        school_id: schoolId,
        admin_user_id: body.admin_user_id,
        admin_name: admin.full_name,
        action: 'reset_monthly',
        target_staff_id: staff_user_id,
        target_staff_name: staff_name || '',
        details: `Reset monthly points for ${mk}`,
        points: -total,
      });

      return Response.json({ success: true });
    }

    // ── RESET ALL STAFF POINTS TO ZERO (this school only) ──
    if (action === 'reset_all') {
      const admin = await verifyAdmin(svc, body.admin_user_id);
      if (!admin) {
        return Response.json({ error: 'Admin access required' }, { status: 403 });
      }
      const schoolId = admin.school_id;

      const mk = monthKey(new Date().toISOString());
      // Scoped to the admin's school only — never touches other schools' staff.
      const staffUsers = await svc.entities.SchoolUser.filter({ role: 'staff', school_id: schoolId });
      let resetCount = 0;

      for (const staff of staffUsers) {
        // Sum lifetime points across all months for this staff member (scoped)
        const logs = await svc.entities.PointLog.filter({ staff_user_id: staff.id, school_id: schoolId });
        const total = logs.reduce((sum, l) => sum + (l.points || 0), 0);
        if (total !== 0) {
          await svc.entities.PointLog.create({
            school_id: schoolId,
            staff_user_id: staff.id,
            staff_name: staff.full_name || '',
            action_type: 'reset',
            task_type: 'bulk_reset_all',
            points: -total,
            reason: 'Bulk reset: all staff points set to zero',
            performed_by: body.admin_user_id,
            performed_by_name: admin.full_name,
            month_key: mk,
          });
          resetCount++;
        }
      }

      await svc.entities.AdminActionLog.create({
        school_id: schoolId,
        admin_user_id: body.admin_user_id,
        admin_name: admin.full_name,
        action: 'reset_monthly',
        target_staff_id: '',
        target_staff_name: '',
        details: `Reset ALL staff points to zero (${resetCount} staff adjusted)`,
        points: 0,
      });

      return Response.json({ success: true, reset_count: resetCount });
    }

    // ── APPROVE BONUS REQUEST ──
    if (action === 'approve_request') {
      const admin = await verifyAdmin(svc, body.admin_user_id);
      if (!admin) {
        return Response.json({ error: 'Admin access required' }, { status: 403 });
      }
      const schoolId = admin.school_id;

      const { request_id, admin_note } = body;
      const requests = await svc.entities.BonusRequest.filter({ id: request_id, school_id: schoolId });
      const req = requests[0];
      if (!req) {
        return Response.json({ error: 'Bonus request not found' }, { status: 404 });
      }

      await svc.entities.BonusRequest.update(request_id, {
        status: 'approved',
        admin_note: admin_note || '',
      });

      await svc.entities.AdminActionLog.create({
        school_id: schoolId,
        admin_user_id: body.admin_user_id,
        admin_name: admin.full_name,
        action: 'approve_bonus',
        target_staff_id: req.staff_user_id || '',
        target_staff_name: req.staff_name || '',
        details: `Approved bonus request for ${req.month_key || ''}`,
      });

      // Notify the teacher
      await svc.entities.StaffNotification.create({
        school_id: schoolId,
        staff_user_id: req.staff_user_id,
        title: '🎉 Bonus Request Approved',
        body: `Your bonus request for ${req.month_key} (₦${req.bonus_amount || 0}) has been approved and is awaiting payment.`,
        type: 'bonus_approved',
        is_read: false,
        bonus_amount: req.bonus_amount || 0,
        month_key: req.month_key,
      });

      return Response.json({ success: true });
    }

    // ── REJECT BONUS REQUEST ──
    if (action === 'reject_request') {
      const admin = await verifyAdmin(svc, body.admin_user_id);
      if (!admin) {
        return Response.json({ error: 'Admin access required' }, { status: 403 });
      }
      const schoolId = admin.school_id;

      const { request_id, admin_note } = body;
      const requests = await svc.entities.BonusRequest.filter({ id: request_id, school_id: schoolId });
      const req = requests[0];
      if (!req) {
        return Response.json({ error: 'Bonus request not found' }, { status: 404 });
      }

      await svc.entities.BonusRequest.update(request_id, {
        status: 'rejected',
        admin_note: admin_note || '',
      });

      await svc.entities.AdminActionLog.create({
        school_id: schoolId,
        admin_user_id: body.admin_user_id,
        admin_name: admin.full_name,
        action: 'reject_bonus',
        target_staff_id: req.staff_user_id || '',
        target_staff_name: req.staff_name || '',
        details: `Rejected bonus request for ${req.month_key || ''}`,
      });

      // Notify the teacher
      await svc.entities.StaffNotification.create({
        school_id: schoolId,
        staff_user_id: req.staff_user_id,
        title: '❌ Bonus Request Rejected',
        body: `Your bonus request for ${req.month_key} (₦${req.bonus_amount || 0}) has been rejected.${admin_note ? `\n\nReason: ${admin_note}` : ''}`,
        type: 'general',
        is_read: false,
        bonus_amount: req.bonus_amount || 0,
        month_key: req.month_key,
      });

      return Response.json({ success: true });
    }

    // ── MARK AS PAID ──
    if (action === 'mark_paid') {
      const admin = await verifyAdmin(svc, body.admin_user_id);
      if (!admin) {
        return Response.json({ error: 'Admin access required' }, { status: 403 });
      }
      const schoolId = admin.school_id;

      const { request_id, reference_number, payment_date, payment_note } = body;
      const requests = await svc.entities.BonusRequest.filter({ id: request_id, school_id: schoolId });
      const req = requests[0];
      if (!req) {
        return Response.json({ error: 'Bonus request not found' }, { status: 404 });
      }

      const paidDate = payment_date || new Date().toISOString();
      const refNum = reference_number || `PAY-${Date.now()}`;
      const note = payment_note || '';

      await svc.entities.BonusRequest.update(request_id, {
        status: 'paid',
        paid_date: paidDate,
        reference_number: refNum,
      });

      // Create payment history record
      await svc.entities.PaymentHistory.create({
        school_id: schoolId,
        staff_user_id: req.staff_user_id,
        staff_name: req.staff_name || '',
        staff_id: req.staff_id || '',
        department: req.department || '',
        month_key: req.month_key,
        points: req.total_points || 0,
        bonus_amount: req.bonus_amount || 0,
        payment_date: paidDate,
        reference_number: refNum,
        bank_name: req.bank_name || '',
        account_number: req.account_number || '',
        paid_by_name: admin.full_name,
        admin_note: note,
        status: 'paid',
      });

      await svc.entities.AdminActionLog.create({
        school_id: schoolId,
        admin_user_id: body.admin_user_id,
        admin_name: admin.full_name,
        action: 'mark_paid',
        target_staff_id: req.staff_user_id,
        target_staff_name: req.staff_name || '',
        details: `Marked bonus paid for ${req.month_key} — Ref: ${refNum}`,
      });

      // Notify the teacher
      await svc.entities.StaffNotification.create({
        school_id: schoolId,
        staff_user_id: req.staff_user_id,
        title: '🎉 Performance Bonus Paid',
        body: `Congratulations! Your monthly performance bonus has been paid successfully.\n\nAmount: ₦${req.bonus_amount || 0}\nMonth: ${req.month_key}\nStatus: Paid\nDate Paid: ${paidDate}\nReference: ${refNum}`,
        type: 'bonus_paid',
        is_read: false,
        bonus_amount: req.bonus_amount || 0,
        month_key: req.month_key,
        payment_date: paidDate,
        reference_number: refNum,
      });

      return Response.json({ success: true, reference_number: refNum, paid_date: paidDate });
    }

    return Response.json({ error: 'Unknown action' }, { status: 400 });
  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
});