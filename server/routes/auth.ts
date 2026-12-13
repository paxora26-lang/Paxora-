import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import {
  createSupabaseAdminClient,
  createSupabaseAnonClient,
  createSupabaseUserClient,
  isServiceRoleConfigured,
  requireAuthUser,
  type AuthenticatedRequest,
} from '../supabase.ts';
import { hasAppMetadataChanged } from '../authHelpers.ts';
import { createRateLimiter } from '../rateLimit.ts';

const router = Router();

const authLimiter = createRateLimiter({
  windowMs: 5 * 60 * 1000,
  maxRequests: 15,
  message: 'Too many authentication attempts. Please wait a few minutes and try again.',
});

const loginSchema = z.object({
  login_id: z.string().trim().min(1, 'Login ID is required').max(200),
  password: z.string().min(1, 'Password is required').max(200),
  expected_role: z.enum(['admin', 'staff', 'student', 'parent']).optional(),
});

const platformLoginSchema = z.object({
  email: z.string().trim().email('Valid email address is required').max(200),
  password: z.string().min(1, 'Password is required').max(200),
});

const resetPasswordSchema = z.object({
  email: z.string().trim().email('Valid email address is required').max(200),
  redirect_to: z.string().url().optional(),
});

const changePasswordSchema = z.object({
  current_password: z.string().min(1).max(200),
  new_password: z.string().min(8, 'New password must be at least 8 characters').max(200),
});

function toCanonicalAuthEmail(loginId: string, schoolId?: string | null): string {
  const normalized = loginId.toLowerCase().trim();
  if (normalized.includes('@')) return normalized;
  const safeUser = normalized.replace(/[^a-z0-9._-]/g, '-');
  const safeSchool = (schoolId || 'school').toLowerCase().replace(/[^a-z0-9-]/g, '');
  return `${safeUser}@${safeSchool}.student.paxora.local`;
}

function stripPassword<T extends Record<string, unknown>>(obj: T | null | undefined): Omit<T, 'password' | 'password_hash'> | null {
  if (!obj) return null;
  const { password: _p, password_hash: _ph, ...safe } = obj;
  return safe;
}

function isPlanExpiredServer(admin: Record<string, unknown> | null): boolean {
  if (!admin || !admin.plan || admin.plan === 'none') return false;
  const expiry = admin.plan_expires_at as string | undefined;
  if (!expiry) return false;
  const expiryDate = new Date(expiry);
  return !Number.isNaN(expiryDate.getTime()) && Date.now() >= expiryDate.getTime();
}

router.post('/login', authLimiter, async (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid login payload' });
    return;
  }

  const { login_id, password, expected_role } = parsed.data;
  const normalizedId = login_id.toLowerCase().trim();
  const anon = createSupabaseAnonClient();
  const adminClient = createSupabaseAdminClient();

  try {
    // 1. Check platform maintenance mode + primary user lookup in parallel
    const settingsClient = adminClient || anon;
    const [settingsRes, schoolUserRes] = await Promise.all([
      settingsClient
        .from('platform_settings')
        .select('maintenance_mode')
        .limit(1)
        .maybeSingle(),
      adminClient
        ? adminClient
            .from('school_user')
            .select('id,login_id,role,staff_role,full_name,school_id,has_branches,account_status,password,auth_user_id')
            .eq('login_id', normalizedId)
            .limit(1)
            .maybeSingle()
        : Promise.resolve({ data: null }),
    ]);

    if (settingsRes.data?.maintenance_mode) {
      res.status(503).json({ error: 'PaxoraEdu is currently under maintenance. Please try again later.' });
      return;
    }

    // 2. If server service-role is configured, perform authoritative lookup & legacy auth.users migration
    if (adminClient) {
      const schoolUser = schoolUserRes.data || null;

      let credRow: Record<string, unknown> | null = null;
      if (!schoolUser) {
        const { data: cred } = await adminClient
          .from('login_credential')
          .select('*')
          .eq('login_id', normalizedId)
          .limit(1)
          .maybeSingle();
        credRow = cred || null;
      }

      const targetUser = schoolUser || credRow;
      if (!targetUser) {
        res.status(401).json({ error: 'Invalid login credentials' });
        return;
      }

      if (targetUser.account_status === 'suspended') {
        res.status(403).json({ error: 'Your account has been suspended. Please contact the school administration.' });
        return;
      }
      if (targetUser.account_status === 'disabled') {
        res.status(403).json({ error: 'Your account has been disabled. Please contact the school administration.' });
        return;
      }

      const userRole = String(targetUser.role || 'student');
      if (expected_role && userRole !== expected_role) {
        res.status(403).json({ error: `This account is registered as a ${userRole}. Please use the ${userRole} portal.` });
        return;
      }

      const schoolId = String(targetUser.school_id || '');
      const profileTable = userRole === 'staff' ? 'staff_member' : userRole === 'student' ? 'student' : null;

      // Parallelize school check, school admin subscription check, and staff/student branch lookup
      const [schoolRes, schoolAdminRes, profileRes] = await Promise.all([
        schoolId
          ? adminClient.from('school').select('id,status').eq('id', schoolId).limit(1).maybeSingle()
          : Promise.resolve({ data: null }),
        schoolId
          ? adminClient
              .from('school_user')
              .select('id,account_status,plan,plan_start_date,plan_expires_at,created_date,has_branches')
              .eq('school_id', schoolId)
              .eq('role', 'admin')
              .limit(1)
              .maybeSingle()
          : Promise.resolve({ data: null }),
        profileTable
          ? adminClient
              .from(profileTable)
              .select('branch_id')
              .eq('user_id', String(targetUser.id))
              .limit(1)
              .maybeSingle()
          : Promise.resolve({ data: null }),
      ]);

      if (schoolId && !schoolRes.data) {
        res.status(403).json({ error: 'This school account no longer exists. Please contact the platform administrator.' });
        return;
      }
      if (schoolRes.data?.status === 'suspended') {
        res.status(403).json({ error: 'This school has been suspended. Please contact the platform administrator.' });
        return;
      }
      if (schoolRes.data?.status === 'disabled') {
        res.status(403).json({ error: 'This school has been disabled. Please contact the platform administrator.' });
        return;
      }

      const schoolAdmin = schoolAdminRes.data || null;
      if (schoolAdmin?.account_status === 'suspended') {
        res.status(403).json({ error: 'This school has been suspended. Please contact the platform administrator.' });
        return;
      }
      if (schoolAdmin?.account_status === 'disabled') {
        res.status(403).json({ error: 'This school has been disabled. Please contact the platform administrator.' });
        return;
      }
      if (isPlanExpiredServer(schoolAdmin)) {
        res.status(403).json({ error: "This school's subscription has expired. Please contact the platform administrator." });
        return;
      }

      const branchId: string | null = (profileRes.data?.branch_id as string) || null;

      const authEmail = toCanonicalAuthEmail(normalizedId, schoolId);
      const appMetadata = {
        school_id: schoolId,
        role: userRole,
        staff_role: (targetUser.staff_role as string) || null,
        branch_id: branchId,
        school_user_id: String(targetUser.id),
        full_name: (targetUser.full_name as string) || null,
        has_branches: Boolean(schoolAdmin?.has_branches ?? targetUser.has_branches ?? false),
      };

      // Try Supabase Auth signInWithPassword first
      let authSession = await anon.auth.signInWithPassword({ email: authEmail, password });

      if (authSession.error || !authSession.data.session) {
        // Verify migrated bcrypt/legacy credential server-side ONLY to migrate into Supabase Auth
        const storedHash = String(
          schoolUser?.password || credRow?.password_hash || ''
        );
        if (!storedHash) {
          res.status(401).json({ error: 'Invalid login credentials' });
          return;
        }
        const isBcrypt = storedHash.startsWith('$2');
        const validLegacy = isBcrypt
          ? await bcrypt.compare(password, storedHash)
          : storedHash === password;

        if (!validLegacy) {
          res.status(401).json({ error: 'Invalid login credentials' });
          return;
        }

        // Provision or update user in authoritative Supabase Auth
        let effectiveAuthId = typeof targetUser.auth_user_id === 'string' ? targetUser.auth_user_id : null;
        if (effectiveAuthId) {
          await adminClient.auth.admin.updateUserById(effectiveAuthId, {
            password,
            app_metadata: appMetadata,
            email_confirm: true,
          });
        } else {
          const { data: createdAuth, error: createErr } = await adminClient.auth.admin.createUser({
            email: authEmail,
            password,
            email_confirm: true,
            app_metadata: appMetadata,
            user_metadata: { full_name: targetUser.full_name || normalizedId },
          });
          if (!createErr && createdAuth?.user?.id) {
            effectiveAuthId = createdAuth.user.id;
          } else {
            // Check if user was already provisioned in auth.users under authEmail
            const { data: userList } = await adminClient.auth.admin.listUsers();
            const existingUser = userList?.users?.find(
              (u) => u.email?.toLowerCase() === authEmail.toLowerCase()
            );
            if (existingUser) {
              effectiveAuthId = existingUser.id;
              await adminClient.auth.admin.updateUserById(existingUser.id, {
                password,
                app_metadata: appMetadata,
                email_confirm: true,
              });
            }
          }

          if (effectiveAuthId && schoolUser?.id) {
            await adminClient
              .from('school_user')
              .update({ auth_user_id: effectiveAuthId })
              .eq('id', schoolUser.id);
          }
        }

        authSession = await anon.auth.signInWithPassword({ email: authEmail, password });
        if (authSession.error || !authSession.data.session) {
          res.status(500).json({ error: 'Failed to establish authenticated session' });
          return;
        }
      } else if (
        authSession.data.user &&
        hasAppMetadataChanged(authSession.data.user.app_metadata as Record<string, unknown>, appMetadata)
      ) {
        // Keep app_metadata synced ONLY when authoritative claims actually changed
        await adminClient.auth.admin
          .updateUserById(authSession.data.user.id, { app_metadata: appMetadata })
          .catch(() => {});
        if (schoolUser?.id && !targetUser.auth_user_id) {
          await adminClient
            .from('school_user')
            .update({ auth_user_id: authSession.data.user.id })
            .eq('id', schoolUser.id);
        }
      }

      const safeUser = {
        id: String(targetUser.id),
        auth_user_id: authSession.data.user?.id || null,
        login_id: normalizedId,
        role: userRole,
        staff_role: (targetUser.staff_role as string) || null,
        full_name: (targetUser.full_name as string) || normalizedId,
        school_id: schoolId,
        branch_id: branchId,
        has_branches: Boolean(schoolAdmin?.has_branches ?? targetUser.has_branches ?? false),
      };

      res.json({
        user: safeUser,
        session: {
          access_token: authSession.data.session.access_token,
          refresh_token: authSession.data.session.refresh_token,
          expires_at: authSession.data.session.expires_at,
        },
      });
      return;
    }

    // 3. No SUPABASE_SERVICE_ROLE_KEY configured yet: still attempt direct Supabase Auth email login
    if (normalizedId.includes('@')) {
      const authSession = await anon.auth.signInWithPassword({
        email: normalizedId,
        password,
      });
      if (!authSession.error && authSession.data.session && authSession.data.user) {
        const meta = (authSession.data.user.app_metadata || {}) as Record<string, unknown>;
        const role = String(meta.role || 'student');
        if (expected_role && role !== expected_role) {
          res.status(403).json({ error: `This account is registered as a ${role}. Please use the ${role} portal.` });
          return;
        }
        res.json({
          user: {
            id: String(meta.school_user_id || authSession.data.user.id),
            auth_user_id: authSession.data.user.id,
            login_id: normalizedId,
            role,
            staff_role: (meta.staff_role as string) || null,
            full_name: (meta.full_name as string) || authSession.data.user.user_metadata?.full_name || normalizedId,
            school_id: (meta.school_id as string) || null,
            branch_id: (meta.branch_id as string) || null,
            has_branches: Boolean(meta.has_branches),
          },
          session: {
            access_token: authSession.data.session.access_token,
            refresh_token: authSession.data.session.refresh_token,
            expires_at: authSession.data.session.expires_at,
          },
        });
        return;
      }
    }

    res.status(503).json({
      error: 'Server authentication requires SUPABASE_SERVICE_ROLE_KEY to verify legacy school accounts or migrate them to Supabase Auth.',
      code: 'SERVER_CONFIG_MISSING',
    });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Authentication failed' });
  }
});

router.post('/platform-login', authLimiter, async (req, res) => {
  const parsed = platformLoginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid credentials' });
    return;
  }

  const normalizedEmail = parsed.data.email.toLowerCase().trim();
  const { password } = parsed.data;
  const anon = createSupabaseAnonClient();
  const adminClient = createSupabaseAdminClient();

  try {
    if (adminClient) {
      const { data: pa } = await adminClient
        .from('platform_admin')
        .select('*')
        .eq('email', normalizedEmail)
        .limit(1)
        .maybeSingle();

      if (!pa) {
        res.status(401).json({ error: 'Invalid email or password' });
        return;
      }
      if (pa.status !== 'active') {
        res.status(403).json({ error: 'Your account has been suspended. Contact the platform owner.' });
        return;
      }

      const appMetadata = {
        is_platform_admin: true,
        platform_role: pa.role,
        platform_admin_id: pa.id,
        full_name: pa.full_name,
      };

      let authSession = await anon.auth.signInWithPassword({ email: normalizedEmail, password });
      if (authSession.error || !authSession.data.session) {
        const storedHash = String(pa.password || '');
        const valid = storedHash.startsWith('$2')
          ? await bcrypt.compare(password, storedHash)
          : storedHash === password;
        if (!valid) {
          res.status(401).json({ error: 'Invalid email or password' });
          return;
        }
        if (pa.auth_user_id) {
          await adminClient.auth.admin.updateUserById(String(pa.auth_user_id), {
            password,
            app_metadata: appMetadata,
            email_confirm: true,
          });
        } else {
          const { data: created } = await adminClient.auth.admin.createUser({
            email: normalizedEmail,
            password,
            email_confirm: true,
            app_metadata: appMetadata,
            user_metadata: { full_name: pa.full_name },
          });
          if (created?.user?.id) {
            await adminClient.from('platform_admin').update({ auth_user_id: created.user.id }).eq('id', pa.id);
          }
        }
        authSession = await anon.auth.signInWithPassword({ email: normalizedEmail, password });
        if (authSession.error || !authSession.data.session) {
          res.status(500).json({ error: 'Failed to initialize platform session' });
          return;
        }
      } else if (authSession.data.user) {
        const existingMeta = (authSession.data.user.app_metadata || {}) as Record<string, unknown>;
        if (
          existingMeta.is_platform_admin !== true ||
          existingMeta.platform_role !== pa.role ||
          existingMeta.platform_admin_id !== pa.id
        ) {
          void adminClient.auth.admin
            .updateUserById(authSession.data.user.id, { app_metadata: appMetadata })
            .catch(() => {});
        }
      }

      void adminClient
        .from('platform_admin')
        .update({ last_login: new Date().toISOString() })
        .eq('id', pa.id)
        .then(() => {}, () => {});

      const safeAdmin = stripPassword(pa);
      res.json({
        user: safeAdmin,
        session: {
          access_token: authSession.data.session.access_token,
          refresh_token: authSession.data.session.refresh_token,
          expires_at: authSession.data.session.expires_at,
        },
      });
      return;
    }

    // Without service role key, allow direct Supabase Auth login for provisioned platform admins
    const authSession = await anon.auth.signInWithPassword({ email: normalizedEmail, password });
    if (!authSession.error && authSession.data.session && authSession.data.user) {
      const meta = (authSession.data.user.app_metadata || {}) as Record<string, unknown>;

      let isPlatform = Boolean(meta.is_platform_admin);
      let platformRole = (meta.platform_role as string) || 'PLATFORM_ADMIN';
      let platformAdminId = (meta.platform_admin_id as string) || authSession.data.user.id;
      let fullName = (meta.full_name as string) || normalizedEmail;

      if (!isPlatform) {
        try {
          const userClient = createSupabaseUserClient(authSession.data.session.access_token);
          const { data: pa } = await userClient
            .from('platform_admin')
            .select('id,email,full_name,role,status')
            .or(`auth_user_id.eq.${authSession.data.user.id},email.eq.${normalizedEmail}`)
            .limit(1)
            .maybeSingle();
          if (pa && pa.status === 'active') {
            isPlatform = true;
            platformRole = pa.role || platformRole;
            platformAdminId = pa.id;
            fullName = pa.full_name || fullName;
          }
        } catch {
          // non-blocking
        }
      }

      if (!isPlatform) {
        res.status(403).json({ error: 'Access denied: not a platform administrator' });
        return;
      }

      res.json({
        user: {
          id: String(platformAdminId),
          email: normalizedEmail,
          full_name: fullName,
          role: platformRole,
          status: 'active',
        },
        session: {
          access_token: authSession.data.session.access_token,
          refresh_token: authSession.data.session.refresh_token,
          expires_at: authSession.data.session.expires_at,
        },
      });
      return;
    }

    res.status(503).json({
      error: 'Platform authentication requires SUPABASE_SERVICE_ROLE_KEY in server secrets for initial credential sync.',
      code: 'SERVER_CONFIG_MISSING',
    });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Platform login failed' });
  }
});

router.get('/session', requireAuthUser, (req: AuthenticatedRequest, res) => {
  res.json({ user: req.authUser });
});

router.post('/logout', requireAuthUser, async (req: AuthenticatedRequest, res) => {
  try {
    const userClient = createSupabaseUserClient(req.authUser!.accessToken);
    await userClient.auth.signOut();
  } catch {
    // Non-blocking logout
  }
  res.json({ success: true });
});

router.post('/password-reset', authLimiter, async (req, res) => {
  const parsed = resetPasswordSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Valid email required' });
    return;
  }
  try {
    const anon = createSupabaseAnonClient();
    await anon.auth.resetPasswordForEmail(parsed.data.email, {
      ...(parsed.data.redirect_to ? { redirectTo: parsed.data.redirect_to } : {}),
    });
    res.json({
      success: true,
      message: 'If an account matches that email address, a password reset email has been sent.',
    });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Password reset failed' });
  }
});

router.post('/change-password', requireAuthUser, async (req: AuthenticatedRequest, res) => {
  const parsed = changePasswordSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid password payload' });
    return;
  }
  const { current_password, new_password } = parsed.data;
  const authUser = req.authUser!;
  const anon = createSupabaseAnonClient();
  const adminClient = createSupabaseAdminClient();

  try {
    // Verify current password via Supabase Auth
    const reauth = await anon.auth.signInWithPassword({
      email: authUser.email,
      password: current_password,
    });
    if (reauth.error || !reauth.data.session) {
      res.status(401).json({ error: 'Current password is incorrect' });
      return;
    }

    if (adminClient) {
      const { error: updErr } = await adminClient.auth.admin.updateUserById(authUser.authUserId, {
        password: new_password,
      });
      if (updErr) {
        res.status(500).json({ error: updErr.message });
        return;
      }
    } else {
      const userClient = createSupabaseUserClient(reauth.data.session.access_token);
      const { error: updErr } = await userClient.auth.updateUser({ password: new_password });
      if (updErr) {
        res.status(500).json({ error: updErr.message });
        return;
      }
    }

    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to change password' });
  }
});

const checkUniquenessSchema = z.object({
  login_ids: z.array(z.string().trim().min(1).max(200)).min(1).max(200),
});

router.post('/check-uniqueness', requireAuthUser, async (req: AuthenticatedRequest, res) => {
  const authUser = req.authUser!;
  if (!authUser.isPlatformAdmin && authUser.role !== 'admin' && authUser.role !== 'staff') {
    res.status(403).json({ error: 'Only school staff, administrators, or platform admins may check login ID uniqueness' });
    return;
  }

  const parsed = checkUniquenessSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid login_ids payload' });
    return;
  }

  const adminClient = createSupabaseAdminClient();
  if (!adminClient) {
    res.status(503).json({
      error: 'Uniqueness verification requires SUPABASE_SERVICE_ROLE_KEY on the server.',
      code: 'SERVER_CONFIG_MISSING',
    });
    return;
  }

  try {
    const normalized = Array.from(new Set(parsed.data.login_ids.map((id) => id.toLowerCase().trim())));
    const [suRes, idxRes] = await Promise.all([
      adminClient.from('school_user').select('login_id').in('login_id', normalized),
      adminClient.from('login_index').select('login_id').in('login_id', normalized),
    ]);

    const duplicates = new Set<string>();
    for (const row of suRes.data || []) {
      if (row?.login_id) duplicates.add(String(row.login_id).toLowerCase().trim());
    }
    for (const row of idxRes.data || []) {
      if (row?.login_id) duplicates.add(String(row.login_id).toLowerCase().trim());
    }

    res.json({ duplicates: Array.from(duplicates) });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Uniqueness check failed' });
  }
});

router.get('/status', (_req, res) => {
  res.json({
    serviceRoleConfigured: isServiceRoleConfigured(),
  });
});

export default router;
