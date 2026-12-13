import React from 'react';
import { base44 } from '@/api/base44Client';
import { toast } from 'sonner';
import { motion } from 'framer-motion';
import { Trophy, Sparkles } from 'lucide-react';

export const TASK_LABELS = {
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

export const TASK_ICONS = {
  daily_login: '🔑',
  attendance_submitted: '📋',
  lesson_note_uploaded: '📓',
  assignment_uploaded: '📝',
  student_result_uploaded: '📊',
  weekly_report_submitted: '📈',
  announcement_read: '📢',
  training_completed: '🎓',
  admin_bonus: '⭐',
};

export function getCurrentMonthKey() {
  return new Date().toISOString().substring(0, 7);
}

export function getToday() {
  return new Date().toISOString().split('T')[0];
}

function monthKey(dateStr) {
  return dateStr ? dateStr.substring(0, 7) : new Date().toISOString().substring(0, 7);
}

/**
 * Calculate bonus amount from points and bonus level config.
 */
export function calculateBonusAmount(points, bonusLevels) {
  if (!bonusLevels || !bonusLevels.length || points < 0) return 0;
  const sorted = [...bonusLevels].sort((a, b) => a.min_points - b.min_points);
  for (const level of sorted) {
    if (points >= level.min_points && points <= level.max_points) {
      return level.amount;
    }
  }
  // Points exceed all defined levels → return the highest tier amount
  const highest = sorted[sorted.length - 1];
  if (points >= highest.min_points) return highest.amount;
  return 0;
}

/**
 * Show an animated success notification when points are earned.
 */
export function showPointsToast(points, taskName) {
  const icon = TASK_ICONS[Object.keys(TASK_LABELS).find(k => TASK_LABELS[k] === taskName)] || '🎉';
  toast.custom(
    () => (
      <motion.div
        initial={{ opacity: 0, y: -20, scale: 0.9 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, scale: 0.9 }}
        transition={{ type: 'spring', stiffness: 300, damping: 20 }}
        className="bg-card border border-amber-200 dark:border-amber-500/30 rounded-2xl shadow-xl p-4 max-w-sm w-full"
      >
        <div className="flex items-start gap-3">
          <div className="flex items-center justify-center w-11 h-11 rounded-xl bg-gradient-to-br from-amber-400 to-amber-600 text-white text-xl shrink-0">
            {icon}
          </div>
          <div className="flex-1">
            <div className="flex items-center gap-1.5">
              <Trophy className="w-3.5 h-3.5 text-amber-500" />
              <p className="font-bold text-sm text-foreground">Congratulations!</p>
            </div>
            <p className="text-sm text-foreground mt-0.5">{taskName}</p>
            <div className="flex items-center gap-1.5 mt-1.5">
              <Sparkles className="w-3.5 h-3.5 text-amber-500" />
              <p className="text-sm font-bold text-amber-600 dark:text-amber-400">+{points} Performance Points Earned</p>
            </div>
          </div>
        </div>
      </motion.div>
    ),
    { duration: 4000, position: 'top-center' }
  );
}

// Client-side duplicate prevention: in-flight requests + session-awarded records.
const inFlightAwards = new Map(); // key -> Promise
const awardedKey = (staffId, taskType, refId) => `${staffId}:${taskType}:${refId}`;
const awardedFlags = (() => {
  try { return new Set(JSON.parse(sessionStorage.getItem('awardedPoints') || '[]')); }
  catch { return new Set(); }
})();
function persistAwarded() {
  try { sessionStorage.setItem('awardedPoints', JSON.stringify([...awardedFlags])); } catch { /* ignore */ }
}

/**
 * Award performance points via direct entity API — no backend function, works
 * during credit exhaustion.  school_id is auto-injected by the data proxy.
 */
export async function awardPoints(staffUser, taskType, referenceId, taskDate) {
  if (!staffUser || !taskType) return { success: false };
  const date = taskDate || getToday();
  const refId = referenceId || `${taskType}_${date}`;
  const key = awardedKey(staffUser.id, taskType, refId);

  if (awardedFlags.has(key)) return { success: false, already_awarded: true };
  if (inFlightAwards.has(key)) return inFlightAwards.get(key);

  const promise = (async () => {
    try {
      // Load this school's reward config (auto-seed defaults if none exists).
      let configs = await base44.entities.RewardConfig.list();
      if (!configs.length) {
        await base44.entities.RewardConfig.create({
          enabled: true, max_monthly_bonus: 500,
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
        configs = await base44.entities.RewardConfig.list();
      }
      const cfg = configs[0];
      if (!cfg.enabled) return { success: false, reason: 'rewards_disabled' };
      if (!cfg.tasks_enabled || !cfg.tasks_enabled[taskType]) return { success: false, reason: 'task_disabled' };

      // Duplicate prevention: same staff + task + reference_id.
      const existing = await base44.entities.PerformanceActivity.filter({
        staff_user_id: staffUser.id, task_type: taskType, reference_id: refId,
      });
      if (existing.length > 0) {
        awardedFlags.add(key);
        persistAwarded();
        return { success: false, already_awarded: true };
      }

      const points = (cfg.task_points && cfg.task_points[taskType]) || 0;
      const mk = monthKey(date);
      const taskName = TASK_LABELS[taskType] || taskType;
      const displayName = staffUser.full_name || '';

      await base44.entities.PerformanceActivity.create({
        staff_user_id: staffUser.id,
        staff_name: displayName,
        task_type: taskType,
        task_name: taskName,
        reference_id: refId,
        points,
        task_date: date,
        month_key: mk,
        status: 'completed',
      });
      await base44.entities.PointLog.create({
        staff_user_id: staffUser.id,
        staff_name: displayName,
        action_type: 'award',
        task_type: taskType,
        points,
        reason: taskName,
        performed_by: staffUser.id,
        performed_by_name: displayName,
        month_key: mk,
      });

      awardedFlags.add(key);
      persistAwarded();
      showPointsToast(points, taskName);
      return { success: true, points, task_name: taskName };
    } catch (e) {
      console.error('Award points error:', e);
      return { success: false, error: e.message };
    } finally {
      inFlightAwards.delete(key);
    }
  })();

  inFlightAwards.set(key, promise);
  return promise;
}

/**
 * Admin action: add or deduct points for a teacher.
 */
export async function adminAdjustPoints(adminUser, staffUserId, staffName, points, reason, adjustType) {
  try {
    const signedPoints = adjustType === 'deduct' ? -Math.abs(Number(points)) : Math.abs(Number(points));
    const mk = monthKey(new Date().toISOString());
    const actionType = adjustType === 'deduct' ? 'admin_deduct' : 'admin_add';
    const reasonText = reason || (adjustType === 'deduct' ? 'Admin deduction' : 'Admin bonus');

    await base44.entities.PointLog.create({
      staff_user_id: staffUserId,
      staff_name: staffName || '',
      action_type: actionType,
      task_type: 'admin_bonus',
      points: signedPoints,
      reason: reasonText,
      performed_by: adminUser.id,
      performed_by_name: adminUser.full_name,
      month_key: mk,
    });
    await base44.entities.AdminActionLog.create({
      admin_user_id: adminUser.id,
      admin_name: adminUser.full_name,
      action: adjustType === 'deduct' ? 'deduct_points' : 'add_points',
      target_staff_id: staffUserId,
      target_staff_name: staffName || '',
      details: reasonText,
      points: signedPoints,
    });
    return { success: true, points: signedPoints };
  } catch (e) {
    console.error('Admin adjust error:', e);
    return { error: e.message };
  }
}

/**
 * Admin action: reset monthly points for a teacher.
 */
export async function adminResetMonthly(adminUser, staffUserId, staffName, monthKeyStr) {
  try {
    const mk = monthKeyStr || getCurrentMonthKey();
    const logs = await base44.entities.PointLog.filter({ staff_user_id: staffUserId, month_key: mk });
    const total = logs.reduce((sum, l) => sum + (l.points || 0), 0);

    if (total !== 0) {
      await base44.entities.PointLog.create({
        staff_user_id: staffUserId,
        staff_name: staffName || '',
        action_type: 'reset',
        task_type: 'monthly_reset',
        points: -total,
        reason: `Monthly reset for ${mk}`,
        performed_by: adminUser.id,
        performed_by_name: adminUser.full_name,
        month_key: mk,
      });
    }
    await base44.entities.AdminActionLog.create({
      admin_user_id: adminUser.id,
      admin_name: adminUser.full_name,
      action: 'reset_monthly',
      target_staff_id: staffUserId,
      target_staff_name: staffName || '',
      details: `Reset monthly points for ${mk}`,
      points: -total,
    });
    return { success: true };
  } catch (e) {
    console.error('Admin reset error:', e);
    return { error: e.message };
  }
}

/**
 * Admin action: reset ALL staff points to zero (this school only).
 */
export async function adminResetAll(adminUser) {
  try {
    const mk = getCurrentMonthKey();
    const staffUsers = await base44.entities.SchoolUser.filter({ role: 'staff' });
    let resetCount = 0;

    for (const staff of staffUsers) {
      const logs = await base44.entities.PointLog.filter({ staff_user_id: staff.id });
      const total = logs.reduce((sum, l) => sum + (l.points || 0), 0);
      if (total !== 0) {
        await base44.entities.PointLog.create({
          staff_user_id: staff.id,
          staff_name: staff.full_name || '',
          action_type: 'reset',
          task_type: 'bulk_reset_all',
          points: -total,
          reason: 'Bulk reset: all staff points set to zero',
          performed_by: adminUser.id,
          performed_by_name: adminUser.full_name,
          month_key: mk,
        });
        resetCount++;
      }
    }
    await base44.entities.AdminActionLog.create({
      admin_user_id: adminUser.id,
      admin_name: adminUser.full_name,
      action: 'reset_monthly',
      target_staff_id: '',
      target_staff_name: '',
      details: `Reset ALL staff points to zero (${resetCount} staff adjusted)`,
      points: 0,
    });
    return { success: true, reset_count: resetCount };
  } catch (e) {
    console.error('Reset all error:', e);
    return { error: e.message };
  }
}

/**
 * Admin action: approve a bonus request.
 */
export async function adminApproveRequest(adminUser, requestId, note) {
  try {
    await base44.entities.BonusRequest.update(requestId, {
      status: 'approved',
      admin_note: note || '',
    });
    const requests = await base44.entities.BonusRequest.filter({ id: requestId });
    const req = requests[0];
    if (req) {
      await base44.entities.AdminActionLog.create({
        admin_user_id: adminUser.id,
        admin_name: adminUser.full_name,
        action: 'approve_bonus',
        target_staff_id: req.staff_user_id || '',
        target_staff_name: req.staff_name || '',
        details: `Approved bonus request for ${req.month_key || ''}`,
      });
      await base44.entities.StaffNotification.create({
        staff_user_id: req.staff_user_id,
        title: 'Bonus Request Approved',
        body: `Your bonus request for ${req.month_key} (₦${req.bonus_amount || 0}) has been approved and is awaiting payment.`,
        type: 'bonus_approved',
        is_read: false,
        bonus_amount: req.bonus_amount || 0,
        month_key: req.month_key,
      });
    }
    return { success: true };
  } catch (e) {
    console.error('Approve error:', e);
    return { error: e.message };
  }
}

/**
 * Admin action: reject a bonus request.
 */
export async function adminRejectRequest(adminUser, requestId, note) {
  try {
    await base44.entities.BonusRequest.update(requestId, {
      status: 'rejected',
      admin_note: note || '',
    });
    const requests = await base44.entities.BonusRequest.filter({ id: requestId });
    const req = requests[0];
    if (req) {
      await base44.entities.AdminActionLog.create({
        admin_user_id: adminUser.id,
        admin_name: adminUser.full_name,
        action: 'reject_bonus',
        target_staff_id: req.staff_user_id || '',
        target_staff_name: req.staff_name || '',
        details: `Rejected bonus request for ${req.month_key || ''}`,
      });
      await base44.entities.StaffNotification.create({
        staff_user_id: req.staff_user_id,
        title: 'Bonus Request Rejected',
        body: `Your bonus request for ${req.month_key} (₦${req.bonus_amount || 0}) has been rejected.${note ? `\n\nReason: ${note}` : ''}`,
        type: 'general',
        is_read: false,
        bonus_amount: req.bonus_amount || 0,
        month_key: req.month_key,
      });
    }
    return { success: true };
  } catch (e) {
    console.error('Reject error:', e);
    return { error: e.message };
  }
}

/**
 * Admin action: mark a bonus request as paid.
 */
export async function adminMarkPaid(adminUser, requestId, referenceNumber, paymentDate, paymentNote) {
  try {
    const requests = await base44.entities.BonusRequest.filter({ id: requestId });
    const req = requests[0];
    if (!req) return { error: 'Bonus request not found' };

    const paidDate = paymentDate || new Date().toISOString();
    const refNum = referenceNumber || `PAY-${Date.now()}`;
    const note = paymentNote || '';

    await base44.entities.BonusRequest.update(requestId, {
      status: 'paid',
      paid_date: paidDate,
      reference_number: refNum,
    });
    await base44.entities.PaymentHistory.create({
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
      paid_by_name: adminUser.full_name,
      admin_note: note,
      status: 'paid',
    });
    await base44.entities.AdminActionLog.create({
      admin_user_id: adminUser.id,
      admin_name: adminUser.full_name,
      action: 'mark_paid',
      target_staff_id: req.staff_user_id,
      target_staff_name: req.staff_name || '',
      details: `Marked bonus paid for ${req.month_key} — Ref: ${refNum}`,
    });
    await base44.entities.StaffNotification.create({
      staff_user_id: req.staff_user_id,
      title: 'Performance Bonus Paid',
      body: `Congratulations! Your monthly performance bonus has been paid successfully.\n\nAmount: ₦${req.bonus_amount || 0}\nMonth: ${req.month_key}\nStatus: Paid\nDate Paid: ${paidDate}\nReference: ${refNum}`,
      type: 'bonus_paid',
      is_read: false,
      bonus_amount: req.bonus_amount || 0,
      month_key: req.month_key,
      payment_date: paidDate,
      reference_number: refNum,
    });
    return { success: true, reference_number: refNum, paid_date: paidDate };
  } catch (e) {
    console.error('Mark paid error:', e);
    return { error: e.message };
  }
}