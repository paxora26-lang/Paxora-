import crypto from 'node:crypto';
import { Router, type Response } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import {
  createSupabaseAdminClient,
  requireAuthUser,
  type AuthenticatedRequest,
  type VerifiedAuthUser,
} from '../supabase.ts';
import { getServerEmailCapabilities } from '../services/emailService.ts';

const router = Router();

function toCanonicalAuthEmail(loginId: string, schoolId?: string | null): string {
  const normalized = loginId.toLowerCase().trim();
  if (normalized.includes('@')) return normalized;
  const safeUser = normalized.replace(/[^a-z0-9._-]/g, '-');
  const safeSchool = (schoolId || 'school').toLowerCase().replace(/[^a-z0-9-]/g, '');
  return `${safeUser}@${safeSchool}.student.paxora.local`;
}

function isSchoolAdmin(user: VerifiedAuthUser | undefined): boolean {
  if (!user) return false;
  if (user.isPlatformAdmin) return true;
  if (user.role === 'admin') return true;
  if (user.role === 'staff' && user.staffRole === 'vice_admin') return true;
  return false;
}

function isFeeOfficer(user: VerifiedAuthUser | undefined): boolean {
  if (isSchoolAdmin(user)) return true;
  return Boolean(user && user.role === 'staff' && user.staffRole === 'account_officer');
}

function requireServiceRole(res: Response) {
  const adminClient = createSupabaseAdminClient();
  if (!adminClient) {
    res.status(503).json({
      error: 'Privileged server actions require SUPABASE_SERVICE_ROLE_KEY in server secrets.',
      code: 'SERVER_CONFIG_MISSING',
    });
    return null;
  }
  return adminClient;
}

const createSchoolUserSchema = z.object({
  role: z.enum(['staff', 'student', 'parent']),
  login_id: z.string().trim().min(2).max(200),
  password: z.string().min(6).max(200),
  full_name: z.string().trim().min(1).max(200),
  staff_role: z
    .enum([
      'teacher',
      'vice_admin',
      'class_teacher',
      'subject_teacher',
      'account_officer',
      'receptionist',
      'librarian',
      'inventory_officer',
    ])
    .optional()
    .nullable(),
  email: z.string().trim().email().optional().or(z.literal('')),
  gmail: z.string().trim().email().optional().or(z.literal('')),
  phone: z.string().trim().max(40).optional(),
  branch_id: z.string().trim().optional().nullable(),
  department_id: z.string().trim().optional().nullable(),
  class_id: z.string().trim().optional(),
  section: z.enum(['Primary', 'Junior Secondary', 'Senior Secondary']).optional(),
  admission_number: z.string().trim().max(120).optional(),
  passport_url: z.string().trim().max(500).optional(),
  student_ids: z.array(z.string().trim()).optional(),
  school_id: z.string().trim().optional(),
});

router.post('/users', requireAuthUser, async (req: AuthenticatedRequest, res) => {
  const authUser = req.authUser!;
  if (!isSchoolAdmin(authUser)) {
    res.status(403).json({ error: 'Only school administrators can create accounts' });
    return;
  }

  const parsed = createSchoolUserSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid user payload' });
    return;
  }

  const adminClient = requireServiceRole(res);
  if (!adminClient) return;

  const data = parsed.data;
  const targetSchoolId = authUser.isPlatformAdmin ? data.school_id || authUser.schoolId : authUser.schoolId;
  if (!targetSchoolId) {
    res.status(400).json({ error: 'Missing school_id for account creation' });
    return;
  }

  const normalizedLoginId = data.login_id.toLowerCase().trim();

  try {
    // Verify global uniqueness across school_user and login_index
    const [existingSU, existingIdx] = await Promise.all([
      adminClient.from('school_user').select('id').eq('login_id', normalizedLoginId).limit(1),
      adminClient.from('login_index').select('id').eq('login_id', normalizedLoginId).limit(1),
    ]);
    if ((existingSU.data && existingSU.data.length > 0) || (existingIdx.data && existingIdx.data.length > 0)) {
      res.status(409).json({ error: 'This login ID is already registered on the platform.' });
      return;
    }

    // Enforce subscription limits server-side
    const { data: adminRow } = await adminClient
      .from('school_user')
      .select('max_students,max_staff,max_parents,has_branches')
      .eq('school_id', targetSchoolId)
      .eq('role', 'admin')
      .limit(1)
      .maybeSingle();

    if (adminRow) {
      const limitMap = {
        student: { table: 'student', max: adminRow.max_students ?? 500, label: 'students' },
        staff: { table: 'staff_member', max: adminRow.max_staff ?? 50, label: 'staff' },
        parent: { table: 'parent', max: adminRow.max_parents ?? 1000, label: 'parents' },
      } as const;
      const check = limitMap[data.role];
      const { count } = await adminClient
        .from(check.table)
        .select('id', { count: 'exact', head: true })
        .eq('school_id', targetSchoolId);
      if (typeof count === 'number' && count >= check.max) {
        res.status(403).json({
          error: `Subscription limit reached (${count}/${check.max} ${check.label}). Please upgrade or contact platform admin.`,
        });
        return;
      }
    }

    const now = new Date().toISOString();
    const userId = crypto.randomUUID();
    const passwordHash = await bcrypt.hash(data.password, 10);
    const authEmail = toCanonicalAuthEmail(normalizedLoginId, targetSchoolId);

    const appMetadata = {
      school_id: targetSchoolId,
      role: data.role,
      staff_role: data.role === 'staff' ? data.staff_role || 'teacher' : null,
      branch_id: data.branch_id || null,
      school_user_id: userId,
      full_name: data.full_name,
      has_branches: Boolean(adminRow?.has_branches),
    };

    const { data: createdAuth, error: authErr } = await adminClient.auth.admin.createUser({
      email: authEmail,
      password: data.password,
      email_confirm: true,
      app_metadata: appMetadata,
      user_metadata: { full_name: data.full_name },
    });

    if (authErr || !createdAuth?.user?.id) {
      res.status(400).json({ error: authErr?.message || 'Failed to provision authentication account' });
      return;
    }

    const authUserId = createdAuth.user.id;

    const { error: suErr } = await adminClient.from('school_user').insert({
      id: userId,
      created_date: now,
      updated_date: now,
      created_by_id: authUser.schoolUserId || authUser.authUserId,
      school_id: targetSchoolId,
      auth_user_id: authUserId,
      login_id: normalizedLoginId,
      password: passwordHash,
      role: data.role,
      staff_role: data.role === 'staff' ? data.staff_role || null : null,
      full_name: data.full_name,
      account_status: 'active',
      has_branches: Boolean(adminRow?.has_branches),
    });

    if (suErr) {
      await adminClient.auth.admin.deleteUser(authUserId).catch(() => {});
      res.status(500).json({ error: suErr.message });
      return;
    }

    await adminClient.from('login_credential').insert({
      id: crypto.randomUUID(),
      created_date: now,
      updated_date: now,
      login_id: normalizedLoginId,
      password_hash: passwordHash,
      school_id: targetSchoolId,
      role: data.role,
      account_status: 'active',
    });

    await adminClient.from('login_index').insert({
      id: crypto.randomUUID(),
      created_date: now,
      updated_date: now,
      login_id: normalizedLoginId,
      school_id: targetSchoolId,
      role: data.role,
      account_status: 'active',
      full_name: data.full_name,
      staff_role: data.role === 'staff' ? data.staff_role || null : null,
      branch_id: data.branch_id || null,
      has_branches: Boolean(adminRow?.has_branches),
    });

    const profileId = crypto.randomUUID();
    let profileRecord: Record<string, unknown> = { id: profileId };

    if (data.role === 'staff') {
      const staffPayload: Record<string, unknown> = {
        id: profileId,
        created_date: now,
        updated_date: now,
        created_by_id: authUser.schoolUserId || authUser.authUserId,
        school_id: targetSchoolId,
        auth_user_id: authUserId,
        user_id: userId,
        full_name: data.full_name,
        email: normalizedLoginId,
        department_id: data.department_id || null,
        branch_id: data.branch_id || null,
        ...(data.gmail ? { gmail: data.gmail.toLowerCase() } : {}),
      };
      const { error: pErr } = await adminClient.from('staff_member').insert(staffPayload);
      if (pErr) {
        res.status(500).json({ error: pErr.message });
        return;
      }
      profileRecord = staffPayload;
    } else if (data.role === 'student') {
      if (!data.class_id || !data.section || !data.admission_number) {
        res.status(400).json({ error: 'Student requires class_id, section, and admission_number' });
        return;
      }
      const studentPayload: Record<string, unknown> = {
        id: profileId,
        created_date: now,
        updated_date: now,
        created_by_id: authUser.schoolUserId || authUser.authUserId,
        school_id: targetSchoolId,
        auth_user_id: authUserId,
        user_id: userId,
        full_name: data.full_name,
        admission_number: data.admission_number,
        class_id: data.class_id,
        section: data.section,
        branch_id: data.branch_id || null,
        department_id: data.department_id || null,
        email: data.email ? data.email.toLowerCase() : null,
        passport_url: data.passport_url || null,
      };
      const { error: pErr } = await adminClient.from('student').insert(studentPayload);
      if (pErr) {
        res.status(500).json({ error: pErr.message });
        return;
      }
      profileRecord = studentPayload;
    } else if (data.role === 'parent') {
      const parentPayload: Record<string, unknown> = {
        id: profileId,
        created_date: now,
        updated_date: now,
        created_by_id: authUser.schoolUserId || authUser.authUserId,
        school_id: targetSchoolId,
        auth_user_id: authUserId,
        user_id: userId,
        full_name: data.full_name,
        email: normalizedLoginId,
        phone: data.phone || null,
        branch_id: data.branch_id || null,
        student_ids: data.student_ids || [],
        ...(data.gmail ? { gmail: data.gmail.toLowerCase() } : {}),
      };
      const { error: pErr } = await adminClient.from('parent').insert(parentPayload);
      if (pErr) {
        res.status(500).json({ error: pErr.message });
        return;
      }
      profileRecord = parentPayload;
    }

    await adminClient.from('system_audit_log').insert({
      id: crypto.randomUUID(),
      created_date: now,
      school_id: targetSchoolId,
      action: 'create_user',
      entity_type: data.role,
      entity_id: userId,
      entity_name: data.full_name,
      description: `Created ${data.role} account (${normalizedLoginId})`,
      user_id: authUser.schoolUserId || authUser.authUserId,
      user_name: authUser.fullName || authUser.email,
      user_role: authUser.role,
    });

    res.status(201).json({
      user: {
        id: userId,
        auth_user_id: authUserId,
        login_id: normalizedLoginId,
        role: data.role,
        staff_role: data.role === 'staff' ? data.staff_role || null : null,
        full_name: data.full_name,
        school_id: targetSchoolId,
        account_status: 'active',
      },
      profile: profileRecord,
    });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to create user' });
  }
});

const updateRoleSchema = z.object({
  role: z.enum(['admin', 'staff', 'student', 'parent']).optional(),
  staff_role: z
    .enum([
      'teacher',
      'vice_admin',
      'class_teacher',
      'subject_teacher',
      'account_officer',
      'receptionist',
      'librarian',
      'inventory_officer',
    ])
    .optional()
    .nullable(),
  account_status: z.enum(['active', 'inactive', 'suspended', 'disabled']).optional(),
});

router.patch('/users/:id/role', requireAuthUser, async (req: AuthenticatedRequest, res) => {
  const authUser = req.authUser!;
  if (!isSchoolAdmin(authUser)) {
    res.status(403).json({ error: 'Only administrators can update user roles or status' });
    return;
  }

  const parsed = updateRoleSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid role payload' });
    return;
  }

  const adminClient = requireServiceRole(res);
  if (!adminClient) return;

  const targetId = String(req.params.id);

  try {
    const { data: targetUser, error: findErr } = await adminClient
      .from('school_user')
      .select('id,school_id,auth_user_id,login_id,role,staff_role,account_status,full_name,has_branches')
      .eq('id', targetId)
      .limit(1)
      .maybeSingle();

    if (findErr || !targetUser) {
      res.status(404).json({ error: 'User not found' });
      return;
    }

    if (!authUser.isPlatformAdmin && targetUser.school_id !== authUser.schoolId) {
      res.status(403).json({ error: 'Cross-school modification denied' });
      return;
    }

    const updates: Record<string, unknown> = {
      updated_date: new Date().toISOString(),
    };
    if (parsed.data.role !== undefined) updates.role = parsed.data.role;
    if (parsed.data.staff_role !== undefined) updates.staff_role = parsed.data.staff_role;
    if (parsed.data.account_status !== undefined) updates.account_status = parsed.data.account_status;

    const { error: updErr } = await adminClient
      .from('school_user')
      .update(updates)
      .eq('id', targetId);
    if (updErr) {
      res.status(500).json({ error: updErr.message });
      return;
    }

    // Keep login_index and login_credential in sync
    await adminClient
      .from('login_index')
      .update({
        ...(updates.role ? { role: updates.role } : {}),
        ...(parsed.data.staff_role !== undefined ? { staff_role: parsed.data.staff_role } : {}),
        ...(updates.account_status ? { account_status: updates.account_status } : {}),
      })
      .eq('login_id', targetUser.login_id);

    if (updates.account_status) {
      await adminClient
        .from('login_credential')
        .update({ account_status: updates.account_status })
        .eq('login_id', targetUser.login_id);
    }

    // Sync Supabase auth.users app_metadata
    if (targetUser.auth_user_id) {
      await adminClient.auth.admin.updateUserById(String(targetUser.auth_user_id), {
        app_metadata: {
          school_id: targetUser.school_id,
          school_user_id: targetUser.id,
          role: updates.role || targetUser.role,
          staff_role: parsed.data.staff_role !== undefined ? parsed.data.staff_role : targetUser.staff_role,
          full_name: targetUser.full_name,
          has_branches: Boolean(targetUser.has_branches),
        },
        ...(updates.account_status === 'suspended' || updates.account_status === 'disabled'
          ? { ban_duration: '87600h' }
          : updates.account_status === 'active'
            ? { ban_duration: 'none' }
            : {}),
      });
    }

    await adminClient.from('system_audit_log').insert({
      id: crypto.randomUUID(),
      created_date: new Date().toISOString(),
      school_id: targetUser.school_id,
      action: 'update_user_role',
      entity_type: 'school_user',
      entity_id: targetUser.id,
      entity_name: targetUser.full_name,
      description: `Updated user role/status for ${targetUser.login_id}`,
      user_id: authUser.schoolUserId || authUser.authUserId,
      user_name: authUser.fullName || authUser.email,
      user_role: authUser.role,
      changes: updates,
    });

    res.json({ success: true, id: targetId, updates });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Role update failed' });
  }
});

const adminResetPasswordSchema = z.object({
  new_password: z.string().min(6, 'Password must be at least 6 characters').max(200),
});

router.post('/users/:id/reset-password', requireAuthUser, async (req: AuthenticatedRequest, res) => {
  const authUser = req.authUser!;
  if (!isSchoolAdmin(authUser)) {
    res.status(403).json({ error: 'Only administrators can reset user passwords' });
    return;
  }

  const parsed = adminResetPasswordSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid password reset payload' });
    return;
  }

  const adminClient = requireServiceRole(res);
  if (!adminClient) return;

  const targetId = String(req.params.id);

  try {
    const { data: targetUser, error: findErr } = await adminClient
      .from('school_user')
      .select('id,school_id,auth_user_id,login_id,role,staff_role,full_name,has_branches')
      .eq('id', targetId)
      .limit(1)
      .maybeSingle();

    if (findErr || !targetUser) {
      res.status(404).json({ error: 'User not found' });
      return;
    }

    if (!authUser.isPlatformAdmin && targetUser.school_id !== authUser.schoolId) {
      res.status(403).json({ error: 'Cross-school password reset denied' });
      return;
    }

    const passwordHash = await bcrypt.hash(parsed.data.new_password, 10);
    const now = new Date().toISOString();

    await adminClient
      .from('school_user')
      .update({ password: passwordHash, updated_date: now })
      .eq('id', targetId);

    if (targetUser.login_id) {
      await adminClient
        .from('login_credential')
        .update({ password_hash: passwordHash, updated_date: now })
        .eq('login_id', targetUser.login_id);
    }

    if (targetUser.auth_user_id) {
      await adminClient.auth.admin.updateUserById(String(targetUser.auth_user_id), {
        password: parsed.data.new_password,
      });
    }

    await adminClient.from('system_audit_log').insert({
      id: crypto.randomUUID(),
      created_date: now,
      school_id: targetUser.school_id,
      action: 'admin_reset_password',
      entity_type: 'school_user',
      entity_id: targetUser.id,
      entity_name: targetUser.full_name,
      description: `Administrator reset password for ${targetUser.login_id}`,
      user_id: authUser.schoolUserId || authUser.authUserId,
      user_name: authUser.fullName || authUser.email,
      user_role: authUser.role,
    });

    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Password reset failed' });
  }
});

const updateStudentSchema = z.object({
  class_id: z.string().trim().min(1).optional(),
  section: z.enum(['Primary', 'Junior Secondary', 'Senior Secondary']).optional(),
  department_id: z.string().trim().optional().nullable(),
  branch_id: z.string().trim().optional().nullable(),
  full_name: z.string().trim().min(1).max(200).optional(),
  email: z.string().trim().email().optional().nullable().or(z.literal('')),
});

router.patch('/students/:id', requireAuthUser, async (req: AuthenticatedRequest, res) => {
  const authUser = req.authUser!;
  if (!isSchoolAdmin(authUser)) {
    res.status(403).json({ error: 'Only school administrators can update student records' });
    return;
  }

  const parsed = updateStudentSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid student update payload' });
    return;
  }

  const adminClient = requireServiceRole(res);
  if (!adminClient) return;

  const studentId = String(req.params.id);

  try {
    const { data: student, error: findErr } = await adminClient
      .from('student')
      .select('id,school_id,full_name,class_id')
      .eq('id', studentId)
      .limit(1)
      .maybeSingle();

    if (findErr || !student) {
      res.status(404).json({ error: 'Student not found' });
      return;
    }

    if (!authUser.isPlatformAdmin && student.school_id !== authUser.schoolId) {
      res.status(403).json({ error: 'Cross-school modification denied' });
      return;
    }

    const updates = {
      ...parsed.data,
      updated_date: new Date().toISOString(),
    };

    const { data: updated, error: updErr } = await adminClient
      .from('student')
      .update(updates)
      .eq('id', studentId)
      .select('*')
      .single();

    if (updErr) {
      res.status(500).json({ error: updErr.message });
      return;
    }

    res.json({ student: updated });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Student update failed' });
  }
});

const publishResultsSchema = z.object({
  result_visibility: z.boolean().optional(),
  session: z.string().trim().min(1).max(80).optional(),
  term: z.enum(['First Term', 'Second Term', 'Third Term']).optional(),
  class_id: z.string().trim().optional(),
});

router.post('/results/publish', requireAuthUser, async (req: AuthenticatedRequest, res) => {
  const authUser = req.authUser!;
  if (!isSchoolAdmin(authUser)) {
    res.status(403).json({ error: 'Only school administrators can publish results' });
    return;
  }

  const parsed = publishResultsSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid publish payload' });
    return;
  }

  const adminClient = requireServiceRole(res);
  if (!adminClient) return;

  const schoolId = authUser.schoolId;
  if (!schoolId) {
    res.status(400).json({ error: 'Missing school context' });
    return;
  }

  try {
    if (typeof parsed.data.result_visibility === 'boolean') {
      await adminClient
        .from('school_settings')
        .update({
          result_visibility: parsed.data.result_visibility,
          updated_date: new Date().toISOString(),
        })
        .eq('school_id', schoolId);
    }

    await adminClient.from('system_audit_log').insert({
      id: crypto.randomUUID(),
      created_date: new Date().toISOString(),
      school_id: schoolId,
      action: 'publish_results',
      entity_type: 'score',
      description: `Results publish state updated (${parsed.data.session || 'all'} ${parsed.data.term || ''})`,
      user_id: authUser.schoolUserId || authUser.authUserId,
      user_name: authUser.fullName || authUser.email,
      user_role: authUser.role,
    });

    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to update result visibility' });
  }
});

const verifyPaymentSchema = z.object({
  payment_id: z.string().trim().min(1),
  amount: z.number().positive(),
  payment_method: z.enum(['cash', 'bank_transfer', 'online', 'cheque']),
  payment_date: z.string().trim().min(4).max(40).optional(),
  notes: z.string().trim().max(500).optional(),
});

router.post('/payments/verify', requireAuthUser, async (req: AuthenticatedRequest, res) => {
  const authUser = req.authUser!;
  if (!isFeeOfficer(authUser)) {
    res.status(403).json({ error: 'Only school admins or account officers can record verified payments' });
    return;
  }

  const parsed = verifyPaymentSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid payment payload' });
    return;
  }

  const adminClient = requireServiceRole(res);
  if (!adminClient) return;

  try {
    const { data: invoice, error: findErr } = await adminClient
      .from('payment')
      .select('*')
      .eq('id', parsed.data.payment_id)
      .limit(1)
      .maybeSingle();

    if (findErr || !invoice) {
      res.status(404).json({ error: 'Invoice not found' });
      return;
    }

    if (!authUser.isPlatformAdmin && invoice.school_id !== authUser.schoolId) {
      res.status(403).json({ error: 'Cross-school payment modification denied' });
      return;
    }

    const amountDue = Number(invoice.amount_due || 0);
    const currentPaid = Number(invoice.amount_paid || 0);
    const nextPaid = Math.min(amountDue > 0 ? amountDue : currentPaid + parsed.data.amount, currentPaid + parsed.data.amount);
    const status = nextPaid >= amountDue ? 'paid' : nextPaid > 0 ? 'partial' : 'unpaid';

    const { data: updated, error: updErr } = await adminClient
      .from('payment')
      .update({
        amount_paid: nextPaid,
        status,
        payment_method: parsed.data.payment_method,
        payment_date: parsed.data.payment_date || new Date().toISOString().split('T')[0],
        notes: parsed.data.notes ?? invoice.notes ?? '',
        updated_date: new Date().toISOString(),
      })
      .eq('id', invoice.id)
      .select('*')
      .single();

    if (updErr) {
      res.status(500).json({ error: updErr.message });
      return;
    }

    await adminClient.from('system_audit_log').insert({
      id: crypto.randomUUID(),
      created_date: new Date().toISOString(),
      school_id: invoice.school_id,
      action: 'verify_payment',
      entity_type: 'payment',
      entity_id: invoice.id,
      description: `Recorded payment of ${parsed.data.amount} (${status})`,
      user_id: authUser.schoolUserId || authUser.authUserId,
      user_name: authUser.fullName || authUser.email,
      user_role: authUser.role,
    });

    res.json({ payment: updated });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Payment verification failed' });
  }
});

const superadminSchoolActionSchema = z.object({
  school_id: z.string().trim().min(1),
  status: z.enum(['active', 'suspended', 'disabled']),
  reason: z.string().trim().max(300).optional(),
});

router.post('/superadmin/schools/action', requireAuthUser, async (req: AuthenticatedRequest, res) => {
  const authUser = req.authUser!;
  if (!authUser.isPlatformAdmin || !['OWNER', 'PLATFORM_ADMIN', 'SUPPORT'].includes(authUser.platformRole || '')) {
    res.status(403).json({ error: 'Platform administrator privileges required' });
    return;
  }

  const parsed = superadminSchoolActionSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid school action payload' });
    return;
  }

  const adminClient = requireServiceRole(res);
  if (!adminClient) return;

  const { school_id, status, reason } = parsed.data;
  const now = new Date().toISOString();

  try {
    const { error: schoolErr } = await adminClient
      .from('school')
      .update({ status, updated_date: now })
      .eq('id', school_id);
    if (schoolErr) {
      res.status(500).json({ error: schoolErr.message });
      return;
    }

    await adminClient
      .from('school_user')
      .update({ account_status: status, updated_date: now })
      .eq('school_id', school_id)
      .eq('role', 'admin');

    await adminClient.from('platform_activity_log').insert({
      id: crypto.randomUUID(),
      created_date: now,
      admin_id: authUser.platformAdminId || authUser.authUserId,
      admin_email: authUser.email,
      admin_role: authUser.platformRole || 'PLATFORM_ADMIN',
      action: `school_status_${status}`,
      target_id: school_id,
      description: reason || `Changed school status to ${status}`,
      result: 'success',
    });

    res.json({ success: true, school_id, status });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'School action failed' });
  }
});

const createPlatformAdminSchema = z.object({
  full_name: z.string().trim().min(1).max(200),
  email: z.string().trim().email().max(200),
  password: z.string().min(8).max(200),
  role: z.enum(['OWNER', 'PLATFORM_ADMIN', 'SUPPORT', 'FINANCE', 'AUDITOR', 'DEVELOPER']),
});

router.post('/superadmin/admins', requireAuthUser, async (req: AuthenticatedRequest, res) => {
  const authUser = req.authUser!;
  if (!authUser.isPlatformAdmin || !['OWNER', 'PLATFORM_ADMIN'].includes(authUser.platformRole || '')) {
    res.status(403).json({ error: 'Only platform owners or platform admins can create platform administrators' });
    return;
  }

  const parsed = createPlatformAdminSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid platform admin payload' });
    return;
  }

  const adminClient = requireServiceRole(res);
  if (!adminClient) return;

  const email = parsed.data.email.toLowerCase().trim();
  const now = new Date().toISOString();
  const id = crypto.randomUUID();

  try {
    const { data: existing } = await adminClient
      .from('platform_admin')
      .select('id')
      .eq('email', email)
      .limit(1);
    if (existing && existing.length > 0) {
      res.status(409).json({ error: 'A platform admin with this email already exists' });
      return;
    }

    const { data: createdAuth, error: authErr } = await adminClient.auth.admin.createUser({
      email,
      password: parsed.data.password,
      email_confirm: true,
      app_metadata: {
        is_platform_admin: true,
        platform_role: parsed.data.role,
        platform_admin_id: id,
        full_name: parsed.data.full_name,
      },
      user_metadata: { full_name: parsed.data.full_name },
    });

    if (authErr || !createdAuth?.user?.id) {
      res.status(400).json({ error: authErr?.message || 'Failed to provision platform admin auth account' });
      return;
    }

    const hash = await bcrypt.hash(parsed.data.password, 10);
    const { error: dbErr } = await adminClient.from('platform_admin').insert({
      id,
      created_date: now,
      updated_date: now,
      full_name: parsed.data.full_name,
      email,
      password: hash,
      role: parsed.data.role,
      status: 'active',
      auth_user_id: createdAuth.user.id,
    });

    if (dbErr) {
      await adminClient.auth.admin.deleteUser(createdAuth.user.id).catch(() => {});
      res.status(500).json({ error: dbErr.message });
      return;
    }

    res.status(201).json({
      admin: {
        id,
        full_name: parsed.data.full_name,
        email,
        role: parsed.data.role,
        status: 'active',
      },
    });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to create platform admin' });
  }
});

router.get('/metrics/overview', requireAuthUser, async (req: AuthenticatedRequest, res) => {
  const authUser = req.authUser!;
  if (!authUser.isPlatformAdmin && authUser.role !== 'admin' && authUser.role !== 'staff') {
    res.status(403).json({ error: 'Only school staff or administrators can view overview metrics' });
    return;
  }

  const schoolId =
    authUser.isPlatformAdmin && typeof req.query.school_id === 'string'
      ? req.query.school_id.trim()
      : authUser.schoolId;

  if (!schoolId) {
    res.status(400).json({ error: 'Missing school context' });
    return;
  }

  const adminClient = createSupabaseAdminClient();
  if (!adminClient) {
    res.status(503).json({ error: 'Metrics unavailable without service role configuration', code: 'SERVER_CONFIG_MISSING' });
    return;
  }

  const today = new Date().toISOString().split('T')[0];

  try {
    const [studentsRes, staffRes, parentsRes, classesRes, presentRes, unpaidRes] = await Promise.all([
      adminClient.from('student').select('id', { count: 'exact', head: true }).eq('school_id', schoolId),
      adminClient.from('staff_member').select('id', { count: 'exact', head: true }).eq('school_id', schoolId),
      adminClient.from('parent').select('id', { count: 'exact', head: true }).eq('school_id', schoolId),
      adminClient.from('classes').select('id', { count: 'exact', head: true }).eq('school_id', schoolId),
      adminClient
        .from('attendance')
        .select('id', { count: 'exact', head: true })
        .eq('school_id', schoolId)
        .eq('date', today)
        .eq('status', 'present'),
      adminClient
        .from('payment')
        .select('id', { count: 'exact', head: true })
        .eq('school_id', schoolId)
        .neq('status', 'paid'),
    ]);

    res.json({
      school_id: schoolId,
      studentsCount: studentsRes.count ?? 0,
      staffCount: staffRes.count ?? 0,
      parentsCount: parentsRes.count ?? 0,
      classesCount: classesRes.count ?? 0,
      todayPresentCount: presentRes.count ?? 0,
      unpaidPaymentsCount: unpaidRes.count ?? 0,
    });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load metrics' });
  }
});

router.get('/fees/summary', requireAuthUser, async (req: AuthenticatedRequest, res) => {
  const authUser = req.authUser!;
  if (!isFeeOfficer(authUser)) {
    res.status(403).json({ error: 'Only administrators or account officers can access fee summaries' });
    return;
  }

  const schoolId = authUser.isPlatformAdmin && typeof req.query.school_id === 'string'
    ? req.query.school_id.trim()
    : authUser.schoolId;

  if (!schoolId) {
    res.status(400).json({ error: 'Missing school context' });
    return;
  }

  const adminClient = createSupabaseAdminClient();
  if (!adminClient) {
    res.status(503).json({ error: 'Fee summary unavailable without service role configuration', code: 'SERVER_CONFIG_MISSING' });
    return;
  }

  try {
    // Stream compact columns only to compute exact school totals without downloading student rows
    let totalDue = 0;
    let totalPaid = 0;
    let unpaidCount = 0;
    let totalInvoices = 0;
    const unpaidMap = new Map<string, { studentId: string; totalBalance: number; count: number; invoices: Array<Record<string, unknown>> }>();

    let offset = 0;
    const batch = 1000;
    while (true) {
      const { data, error } = await adminClient
        .from('payment')
        .select('id,student_id,description,amount_due,amount_paid,status,term,session,invoice_number')
        .eq('school_id', schoolId)
        .range(offset, offset + batch - 1);

      if (error) throw error;
      if (!data || data.length === 0) break;

      for (const p of data) {
        totalInvoices++;
        const due = Number(p.amount_due || 0);
        const paid = Number(p.amount_paid || 0);
        totalDue += due;
        totalPaid += paid;
        if (p.status !== 'paid') {
          unpaidCount++;
          const bal = Math.max(0, due - paid);
          if (bal > 0 && p.student_id) {
            const existing = unpaidMap.get(p.student_id) || {
              studentId: p.student_id,
              totalBalance: 0,
              count: 0,
              invoices: [],
            };
            existing.totalBalance += bal;
            existing.count += 1;
            if (existing.invoices.length < 25) {
              existing.invoices.push(p);
            }
            unpaidMap.set(p.student_id, existing);
          }
        }
      }
      if (data.length < batch) break;
      offset += batch;
    }

    const outstandingTop = Array.from(unpaidMap.values())
      .sort((a, b) => b.totalBalance - a.totalBalance)
      .slice(0, 100);

    // Hydrate top 100 outstanding student names/classes in one targeted query
    const topStudentIds = outstandingTop.map((o) => o.studentId);
    let studentInfoMap: Record<string, { full_name?: string; admission_number?: string; class_id?: string }> = {};
    if (topStudentIds.length > 0) {
      const { data: stRows } = await adminClient
        .from('student')
        .select('id,full_name,admission_number,class_id')
        .eq('school_id', schoolId)
        .in('id', topStudentIds);
      for (const s of stRows || []) {
        studentInfoMap[s.id] = s;
      }
    }

    res.json({
      totalDue,
      totalPaid,
      totalOutstanding: Math.max(0, totalDue - totalPaid),
      unpaidCount,
      totalInvoices,
      outstandingStudentsCount: unpaidMap.size,
      outstandingTop: outstandingTop.map((item) => ({
        ...item,
        student: studentInfoMap[item.studentId] || null,
      })),
    });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load fee summary' });
  }
});

router.get('/superadmin/overview', requireAuthUser, async (req: AuthenticatedRequest, res) => {
  const authUser = req.authUser!;
  if (!authUser.isPlatformAdmin) {
    res.status(403).json({ error: 'Platform administrator privileges required' });
    return;
  }

  const adminClient = createSupabaseAdminClient();
  if (!adminClient) {
    res.status(503).json({ error: 'Overview unavailable without service role configuration', code: 'SERVER_CONFIG_MISSING' });
    return;
  }

  const today = new Date().toISOString().slice(0, 10);
  const in14Days = new Date(Date.now() + 14 * 86400 * 1000).toISOString().slice(0, 10);

  try {
    const [
      totalSchools,
      activeSchools,
      suspendedSchools,
      disabledSchools,
      planASchools,
      planBSchools,
      noPlanSchools,
      expiredSchools,
      expiringSoonSchools,
      deliveredEmails,
      pendingEmails,
      retryingEmails,
      failedEmails,
      pendingAiJobs,
      failedAiJobs,
      recentSchoolsRes,
      recentLoginsRes,
      recentActivityRes,
      recentErrorsRes,
      failingJobsRes,
    ] = await Promise.all([
      adminClient.from('school').select('id', { count: 'exact', head: true }),
      adminClient.from('school').select('id', { count: 'exact', head: true }).eq('status', 'active'),
      adminClient.from('school').select('id', { count: 'exact', head: true }).eq('status', 'suspended'),
      adminClient.from('school').select('id', { count: 'exact', head: true }).eq('status', 'disabled'),
      adminClient.from('school').select('id', { count: 'exact', head: true }).eq('plan', 'plan_a'),
      adminClient.from('school').select('id', { count: 'exact', head: true }).eq('plan', 'plan_b'),
      adminClient.from('school').select('id', { count: 'exact', head: true }).eq('plan', 'none'),
      adminClient
        .from('school')
        .select('id', { count: 'exact', head: true })
        .not('subscription_expiry_date', 'is', null)
        .lt('subscription_expiry_date', today),
      adminClient
        .from('school')
        .select('id', { count: 'exact', head: true })
        .not('subscription_expiry_date', 'is', null)
        .gte('subscription_expiry_date', today)
        .lte('subscription_expiry_date', in14Days),
      adminClient.from('notification_job').select('id', { count: 'exact', head: true }).eq('status', 'delivered'),
      adminClient.from('notification_job').select('id', { count: 'exact', head: true }).eq('status', 'pending'),
      adminClient.from('notification_job').select('id', { count: 'exact', head: true }).eq('status', 'retrying'),
      adminClient.from('notification_job').select('id', { count: 'exact', head: true }).eq('status', 'failed'),
      adminClient.from('ai_job').select('id', { count: 'exact', head: true }).eq('status', 'pending'),
      adminClient.from('ai_job').select('id', { count: 'exact', head: true }).eq('status', 'failed'),
      adminClient
        .from('school')
        .select('id,school_name,school_identifier,status,plan,subscription_start_date,subscription_expiry_date,created_date')
        .order('created_date', { ascending: false })
        .limit(10),
      adminClient
        .from('login_log')
        .select('id,user_login_id,user_role,login_status,login_time')
        .order('login_time', { ascending: false })
        .limit(10),
      adminClient
        .from('system_audit_log')
        .select('id,description,action,user_name,school_identifier,created_date')
        .order('created_date', { ascending: false })
        .limit(10),
      adminClient
        .from('system_log')
        .select('id,school_id,level,source,message,created_date')
        .in('level', ['error', 'warning'])
        .order('created_date', { ascending: false })
        .limit(10),
      adminClient
        .from('notification_job')
        .select('school_id,status,error_message,created_date')
        .in('status', ['failed', 'retrying'])
        .order('created_date', { ascending: false })
        .limit(150),
    ]);

    const failingMap = new Map<string, { school_id: string; failedCount: number; retryingCount: number; latestError: string }>();
    for (const job of failingJobsRes.data || []) {
      if (!job.school_id) continue;
      const entry = failingMap.get(job.school_id) || {
        school_id: job.school_id,
        failedCount: 0,
        retryingCount: 0,
        latestError: job.error_message || '',
      };
      if (job.status === 'failed') entry.failedCount += 1;
      else entry.retryingCount += 1;
      if (!entry.latestError && job.error_message) entry.latestError = job.error_message;
      failingMap.set(job.school_id, entry);
    }

    const failingIds = Array.from(failingMap.keys()).slice(0, 15);
    const schoolMetaMap: Record<string, { school_name?: string; school_identifier?: string }> = {};
    if (failingIds.length > 0) {
      const { data: schRows } = await adminClient
        .from('school')
        .select('id,school_name,school_identifier')
        .in('id', failingIds);
      for (const s of schRows || []) {
        schoolMetaMap[s.id] = s;
      }
    }

    const failingEmailSchools = Array.from(failingMap.values())
      .sort((a, b) => (b.failedCount + b.retryingCount) - (a.failedCount + a.retryingCount))
      .slice(0, 10)
      .map((item) => ({
        ...item,
        school_name: schoolMetaMap[item.school_id]?.school_name || 'Unknown School',
        school_identifier: schoolMetaMap[item.school_id]?.school_identifier || item.school_id,
      }));

    const emailCap = getServerEmailCapabilities();

    res.json({
      stats: {
        totalSchools: totalSchools.count ?? 0,
        active: activeSchools.count ?? 0,
        suspended: suspendedSchools.count ?? 0,
        disabled: disabledSchools.count ?? 0,
        planA: planASchools.count ?? 0,
        planB: planBSchools.count ?? 0,
        noPlan: noPlanSchools.count ?? 0,
        expiredCount: expiredSchools.count ?? 0,
        expiringSoonCount: expiringSoonSchools.count ?? 0,
      },
      emailQueue: {
        delivered: deliveredEmails.count ?? 0,
        pending: pendingEmails.count ?? 0,
        retrying: retryingEmails.count ?? 0,
        failed: failedEmails.count ?? 0,
      },
      aiQueue: {
        pending: pendingAiJobs.count ?? 0,
        failed: failedAiJobs.count ?? 0,
      },
      integrations: {
        geminiConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()),
        emailConfigured: emailCap.centralConfigured,
        emailProvider: emailCap.provider,
        supabaseServiceRole: true,
      },
      recentSchools: recentSchoolsRes.data || [],
      recentLogins: recentLoginsRes.data || [],
      recentActivity: recentActivityRes.data || [],
      recentErrors: recentErrorsRes.data || [],
      failingEmailSchools,
    });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load super admin overview' });
  }
});

router.get('/superadmin/email-ops', requireAuthUser, async (req: AuthenticatedRequest, res) => {
  const authUser = req.authUser!;
  if (!authUser.isPlatformAdmin) {
    res.status(403).json({ error: 'Platform administrator privileges required' });
    return;
  }

  const adminClient = requireServiceRole(res);
  if (!adminClient) return;

  try {
    const [jobsRes, deliveredRes, pendingRes, retryingRes, failedRes] = await Promise.all([
      adminClient
        .from('notification_job')
        .select('id,school_id,recipient,subject,status,retry_count,error_message,created_date,sent_time')
        .in('status', ['failed', 'retrying', 'pending'])
        .order('created_date', { ascending: false })
        .limit(150),
      adminClient.from('notification_job').select('id', { count: 'exact', head: true }).eq('status', 'delivered'),
      adminClient.from('notification_job').select('id', { count: 'exact', head: true }).eq('status', 'pending'),
      adminClient.from('notification_job').select('id', { count: 'exact', head: true }).eq('status', 'retrying'),
      adminClient.from('notification_job').select('id', { count: 'exact', head: true }).eq('status', 'failed'),
    ]);

    const schoolIds = Array.from(new Set((jobsRes.data || []).map((j) => j.school_id).filter(Boolean))).slice(0, 30);
    const schoolMap: Record<string, { school_name?: string; school_identifier?: string; school_email?: string }> = {};
    if (schoolIds.length > 0) {
      const { data: schRows } = await adminClient
        .from('school')
        .select('id,school_name,school_identifier,school_email')
        .in('id', schoolIds);
      for (const s of schRows || []) {
        schoolMap[s.id] = s;
      }
    }

    res.json({
      counts: {
        delivered: deliveredRes.count ?? 0,
        pending: pendingRes.count ?? 0,
        retrying: retryingRes.count ?? 0,
        failed: failedRes.count ?? 0,
      },
      jobs: (jobsRes.data || []).map((j) => ({
        ...j,
        school_name: schoolMap[j.school_id]?.school_name || 'Unknown School',
        school_identifier: schoolMap[j.school_id]?.school_identifier || j.school_id,
      })),
    });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load email operations' });
  }
});

export default router;
