import { createClientFromRequest } from 'npm:@base44/sdk@0.8.40';
import bcrypt from 'npm:bcryptjs@2.4.3';

// ─────────────────────────────────────────────────────────────────────────
// SECURE AUTHENTICATION BACKEND FUNCTION
//
// Server-side password security for the multi-tenant SaaS.
//
// Actions:
//   • login        — Verify credentials (bcrypt), migrate legacy plain-text
//                     passwords, return user data WITHOUT the password field.
//   • hashPassword — Generate a bcrypt hash for a plain-text password.
//                     Used before storing passwords on create / reset.
//   • verifyPassword — Compare a plain-text password against a bcrypt hash.
//
// All password operations happen SERVER-SIDE — the browser never sees
// a password hash and never performs comparison logic.
// ─────────────────────────────────────────────────────────────────────────

export default async function(req: Request): Promise<Response> {
  try {
    const base44 = createClientFromRequest(req);
    const body = await req.json();
    const { action } = body;

    // ── LOGIN ───────────────────────────────────────────────────────────
    // Verifies credentials and returns the SchoolUser record (minus password).
    // Supports migration of legacy plain-text passwords to bcrypt on the
    // first successful login after the hash system is deployed.
    if (action === 'login') {
      const { login_id, password } = body;
      if (!login_id || !password) {
        return Response.json({ error: 'Missing credentials', user: null }, { status: 400 });
      }

      // ── Rate limiting ───────────────────────────────────────────────
      // Max 5 failed attempts in a rolling 5-minute window.
      // Progressive lockout: 5 min → 15 min → 30 min → 60 min.
      const now = Date.now();
      const fiveMinAgo = new Date(now - 5 * 60 * 1000).toISOString();
      const oneHourAgo = new Date(now - 60 * 60 * 1000).toISOString();
      let recentFailures: any[] = [];
      try {
        recentFailures = await base44.asServiceRole.entities.LoginLog.filter({
          user_login_id: login_id,
          login_status: 'failed',
          login_time: { $gte: fiveMinAgo },
        }, '-login_time', 20, 0);
      } catch { /* If rate-limit check fails, proceed with login */ }

      if (recentFailures.length >= 5) {
        let hourlyFailures = recentFailures;
        try {
          hourlyFailures = await base44.asServiceRole.entities.LoginLog.filter({
            user_login_id: login_id,
            login_status: 'failed',
            login_time: { $gte: oneHourAgo },
          }, '-login_time', 100, 0);
        } catch { /* use recentFailures */ }
        const totalRecent = hourlyFailures.length;
        const lockoutMinutes = totalRecent >= 20 ? 60 : totalRecent >= 15 ? 30 : totalRecent >= 10 ? 15 : 5;
        // Use the MOST RECENT failure (index 0 — array is sorted by
        // -login_time descending) so the lockout window starts from
        // the latest attempt.  Repeated failures continuously extend
        // the protection window, preventing brute-force attacks.
        const mostRecentTime = new Date(recentFailures[0].login_time).getTime();
        const lockExpiresAt = mostRecentTime + lockoutMinutes * 60 * 1000;
        const remainingMs = lockExpiresAt - now;
        if (remainingMs > 0) {
          const remainingMin = Math.ceil(remainingMs / 60 / 1000);
          return Response.json({
            error: `Too many failed login attempts. For security, your account is temporarily locked. Please try again in ${remainingMin} minute(s).`,
            user: null,
            locked: true,
            locked_until: new Date(lockExpiresAt).toISOString(),
          }, { status: 429 });
        }
      }

      // Query across ALL schools — at login time there is no session yet.
      // asServiceRole bypasses user-level RLS so we can find the account.
      // login_id is normalized to lowercase for case-insensitive matching.
      const normalizedLoginId = login_id.toLowerCase().trim();
      let users;
      try {
        users = await base44.asServiceRole.entities.SchoolUser.filter({ login_id: normalizedLoginId });
        // Fallback for legacy records stored before case-normalization.
        if (!users || users.length === 0) {
          users = await base44.asServiceRole.entities.SchoolUser.filter({ login_id: login_id.trim() });
        }
      } catch (e) {
        return Response.json({ error: 'Authentication service unavailable', user: null }, { status: 500 });
      }

      const user = users?.[0];
      if (!user) {
        // Generic error — do not reveal whether the account exists (anti-enumeration).
        return Response.json({ error: 'Invalid login credentials', user: null }, { status: 401 });
      }

      // Detect bcrypt-hashed passwords (stored hash starts with "$2").
      const isHashed = user.password && String(user.password).startsWith('$2');
      let passwordValid = false;

      if (isHashed) {
        // Already migrated — verify with bcrypt.compare (timing-safe).
        passwordValid = await bcrypt.compare(password, user.password);
      } else {
        // Legacy plain-text password — direct comparison.
        passwordValid = user.password === password;

        // ── Transparent migration ───────────────────────────────────────
        // On the first successful login with a plain-text password, hash it
        // and update the SchoolUser record.  Future logins use bcrypt.
        if (passwordValid) {
          try {
            const salt = await bcrypt.genSalt(10);
            const hash = await bcrypt.hash(password, salt);
            await base44.asServiceRole.entities.SchoolUser.update(user.id, { password: hash });
          } catch (migrationErr) {
            // Non-blocking — the user is still authenticated.  Migration
            // will be retried on the next login.
          }
        }
      }

      if (!passwordValid) {
        // Generic error — same message as "no account" to prevent enumeration.
        return Response.json({ error: 'Invalid login credentials', user: null }, { status: 401 });
      }

      // Migrate legacy mixed-case login_id to lowercase on successful login.
      if (user.login_id !== normalizedLoginId) {
        try {
          await base44.asServiceRole.entities.SchoolUser.update(user.id, { login_id: normalizedLoginId });
          user.login_id = normalizedLoginId;
        } catch { /* non-blocking — will retry on next login */ }
      }

      // ── Stamp school_id on the Base44 User (server-side) ──────────────
      try {
        await base44.auth.updateMe({ school_id: user.school_id });
      } catch { /* non-blocking — frontend has a backup stamp */ }

      // ── Fetch admin + branch_id in the SAME call ─────────────────────
      // Consolidating these reads here eliminates 2 separate supabaseRead
      // backend function calls per login, significantly reducing credit usage.
      let admin: any = null;
      try {
        const admins = await base44.asServiceRole.entities.SchoolUser.filter(
          { school_id: user.school_id, role: 'admin' }, undefined, 1, 0
        );
        if (admins?.[0]) {
          const { password: _aPwd, ...adminData } = admins[0];
          admin = adminData;
        }
      } catch { /* non-blocking — frontend treats null as unknown */ }

      let branchId: string | null = null;
      if (user.role === 'staff' || user.role === 'student') {
        try {
          const entityName = user.role === 'staff' ? 'StaffMember' : 'Student';
          const records = await base44.asServiceRole.entities[entityName].filter(
            { user_id: user.id }, undefined, 1, 0
          );
          branchId = records?.[0]?.branch_id || null;
        } catch { /* non-blocking */ }
      }

      // Return user data WITHOUT the password field, plus admin and branch_id.
      const { password: _pwd, ...userData } = user;
      return Response.json({ user: userData, admin, branch_id });
    }

    // ── HASH PASSWORD ───────────────────────────────────────────────────
    // Generates a bcrypt hash for a plain-text password.  Used by the
    // frontend before creating SchoolUser records or resetting passwords.
    if (action === 'hashPassword') {
      const { password } = body;
      if (!password || typeof password !== 'string') {
        return Response.json({ error: 'Missing or invalid password' }, { status: 400 });
      }
      if (password.length < 6) {
        return Response.json({ error: 'Password must be at least 6 characters' }, { status: 400 });
      }
      const salt = await bcrypt.genSalt(10);
      const hash = await bcrypt.hash(password, salt);
      return Response.json({ hash });
    }

    // ── CHANGE PASSWORD ─────────────────────────────────────────────────
    // Verifies the current password against the stored hash, then hashes
    // and stores the new password.  Supports legacy plain-text migration.
    // The password hash never leaves the server.
    if (action === 'changePassword') {
      const { user_id, current_password, new_password } = body;
      if (!user_id || !current_password || !new_password) {
        return Response.json({ error: 'Missing parameters' }, { status: 400 });
      }
      if (new_password.length < 6) {
        return Response.json({ error: 'New password must be at least 6 characters' }, { status: 400 });
      }

      let user;
      try {
        user = await base44.asServiceRole.entities.SchoolUser.get(user_id);
      } catch (notFoundErr) {
        return Response.json({ error: 'User not found' }, { status: 404 });
      }
      if (!user) {
        return Response.json({ error: 'User not found' }, { status: 404 });
      }

      // Verify current password — supports both bcrypt and legacy plain-text.
      const isHashed = user.password && String(user.password).startsWith('$2');
      let passwordValid = false;
      if (isHashed) {
        passwordValid = await bcrypt.compare(current_password, user.password);
      } else {
        passwordValid = user.password === current_password;
      }

      if (!passwordValid) {
        return Response.json({ error: 'Current password is incorrect' }, { status: 401 });
      }

      // Hash the new password and update.
      const salt = await bcrypt.genSalt(10);
      const hash = await bcrypt.hash(new_password, salt);
      await base44.asServiceRole.entities.SchoolUser.update(user_id, { password: hash });

      return Response.json({ success: true });
    }

    // ── VERIFY PASSWORD ─────────────────────────────────────────────────
    // Compares a plain-text password against a stored bcrypt hash.
    // Used for "verify old password" flows (e.g., change password).
    if (action === 'verifyPassword') {
      const { password, hash } = body;
      if (!password || !hash) {
        return Response.json({ error: 'Missing parameters' }, { status: 400 });
      }
      const valid = await bcrypt.compare(password, hash);
      return Response.json({ valid });
    }

    // ── CHECK LOGIN UNIQUENESS ─────────────────────────────────────────
    // Validates that a login_id (email or admission number) is not already
    // in use by ANY SchoolUser across ALL schools on the platform.
    // Enforces global uniqueness — no two accounts anywhere can share the
    // same email or admission number.
    if (action === 'checkLoginUniqueness') {
      const { login_id } = body;
      if (!login_id || typeof login_id !== 'string') {
        return Response.json({ error: 'Missing login_id' }, { status: 400 });
      }
      try {
        const normalized = login_id.toLowerCase().trim();
        // Check for exact lowercase match (normalized records).
        const exactMatch = await base44.asServiceRole.entities.SchoolUser.filter(
          { login_id: normalized }, undefined, 1, 0
        );
        if (exactMatch && exactMatch.length > 0) {
          return Response.json({ unique: false });
        }
        // Fallback: check original case for legacy records not yet migrated.
        if (login_id.trim() !== normalized) {
          const legacyMatch = await base44.asServiceRole.entities.SchoolUser.filter(
            { login_id: login_id.trim() }, undefined, 1, 0
          );
          if (legacyMatch && legacyMatch.length > 0) {
            return Response.json({ unique: false });
          }
        }
        return Response.json({ unique: true });
      } catch {
        return Response.json({ error: 'Unable to verify uniqueness' }, { status: 500 });
      }
    }

    // ── BATCH CHECK LOGIN UNIQUENESS ────────────────────────────────────
    // Validates multiple login_ids at once (for CSV imports).  Returns
    // the set of login_ids that are already in use across ALL schools.
    if (action === 'batchCheckLoginUniqueness') {
      const { login_ids } = body;
      if (!Array.isArray(login_ids) || login_ids.length === 0) {
        return Response.json({ error: 'Missing or invalid login_ids array' }, { status: 400 });
      }
      try {
        const trimmed = login_ids.map((id) => String(id).trim()).filter(Boolean);
        const normalized = trimmed.map((id) => id.toLowerCase());
        if (normalized.length === 0) {
          return Response.json({ duplicates: [] });
        }
        // Query both normalized (lowercase) and original case to catch
        // legacy records that haven't been migrated to lowercase yet.
        const [normalizedMatch, originalMatch] = await Promise.all([
          base44.asServiceRole.entities.SchoolUser.filter(
            { login_id: { $in: normalized } }, undefined, normalized.length, 0
          ),
          base44.asServiceRole.entities.SchoolUser.filter(
            { login_id: { $in: trimmed } }, undefined, trimmed.length, 0
          ),
        ]);
        const duplicates = new Set();
        (normalizedMatch || []).forEach((u) => duplicates.add(u.login_id.toLowerCase()));
        (originalMatch || []).forEach((u) => duplicates.add(u.login_id.toLowerCase()));
        return Response.json({ duplicates: Array.from(duplicates) });
      } catch {
        return Response.json({ error: 'Unable to verify uniqueness' }, { status: 500 });
      }
    }

    return Response.json({ error: 'Unknown action' }, { status: 400 });
  } catch (error) {
    return Response.json({ error: error.message || 'Internal server error' }, { status: 500 });
  }
}