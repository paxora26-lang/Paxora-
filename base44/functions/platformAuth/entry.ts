import { createClientFromRequest } from 'npm:@base44/sdk@0.8.40';
import bcrypt from 'npm:bcryptjs@2.4.3';
import { waitUntil } from 'base44:runtime';

// ─────────────────────────────────────────────────────────────────────────
// PLATFORM ADMIN AUTHENTICATION BACKEND FUNCTION
//
// Completely independent from SchoolUser, Base44 User, and the school
// authentication system.  All PlatformAdmin records are accessed via
// asServiceRole (bypasses RLS) — the entity's RLS blocks ALL direct
// app-user SDK access with a non-existent role condition.
//
// Actions:
//   • login         — Verify email/password against PlatformAdmin entity
//   • seedOwner     — One-time bootstrap for the first OWNER account
//   • changePassword— Verify current password and update with new hash
//   • createAdmin   — Create a new PlatformAdmin (OWNER only)
//   • listAdmins    — List all PlatformAdmins (any active admin)
//   • updateAdmin   — Update role/status (OWNER only)
//   • deleteAdmin   — Delete a PlatformAdmin (OWNER only, no self-deletion)
//   • getAuditLogs  — Retrieve platform activity logs (OWNER/ADMIN/AUDITOR)
//
// Passwords are hashed with bcrypt SERVER-SIDE — the browser never sees
// a password hash and never performs comparison logic.
// ─────────────────────────────────────────────────────────────────────────

const VALID_ROLES = ['OWNER', 'PLATFORM_ADMIN', 'SUPPORT', 'FINANCE', 'AUDITOR', 'DEVELOPER'];
const VALID_STATUSES = ['active', 'inactive', 'suspended'];

function getRequestInfo(req) {
  const fwd = req.headers.get('x-forwarded-for');
  const ipAddress = fwd ? fwd.split(',')[0].trim() : 'unknown';
  const userAgent = req.headers.get('user-agent') || 'unknown';
  return { ipAddress, userAgent };
}

function stripPassword(admin) {
  if (!admin) return null;
  const { password, ...rest } = admin;
  return rest;
}

async function logActivity(base44, data) {
  try {
    await base44.asServiceRole.entities.PlatformActivityLog.create({
      admin_id: data.admin_id,
      admin_email: data.admin_email || '',
      admin_role: data.admin_role || '',
      action: data.action,
      target_id: data.target_id || null,
      target_email: data.target_email || null,
      description: data.description || '',
      ip_address: data.ip_address || 'unknown',
      user_agent: data.user_agent || 'unknown',
      result: data.result || 'success',
    });
  } catch { /* non-blocking — audit log must not break the flow */ }
}

async function verifyRequester(base44, requesterId, requireOwner) {
  if (!requesterId) return null;
  try {
    const requester = await base44.asServiceRole.entities.PlatformAdmin.get(requesterId);
    if (!requester || requester.status !== 'active') return null;
    if (requireOwner && requester.role !== 'OWNER') return null;
    return requester;
  } catch { return null; }
}

export default async function(req: Request): Promise<Response> {
  try {
    const base44 = createClientFromRequest(req);
    const body = await req.json();
    const { action } = body;
    const { ipAddress, userAgent } = getRequestInfo(req);

    // ── login ──────────────────────────────────────────────────────────
    if (action === 'login') {
      const { email, password } = body;
      if (!email || !password) {
        return Response.json({ error: 'Email and password are required' }, { status: 400 });
      }
      const normalizedEmail = email.toLowerCase().trim();

      // ── Rate limiting (brute-force protection) ──────────────────────
      // Max 5 failed attempts in a rolling 5-minute window.
      const now = Date.now();
      const fiveMinAgo = new Date(now - 5 * 60 * 1000).toISOString();
      let recentFailures: any[] = [];
      try {
        recentFailures = await base44.asServiceRole.entities.PlatformActivityLog.filter({
          admin_email: normalizedEmail,
          action: 'login',
          result: 'failed',
          created_date: { $gte: fiveMinAgo },
        }, '-created_date', 20, 0);
      } catch { /* proceed — don't block login if log query fails */ }

      if (recentFailures.length >= 5) {
        const mostRecent = new Date(recentFailures[0].created_date).getTime();
        const lockExpiresAt = mostRecent + 5 * 60 * 1000;
        const remainingMs = lockExpiresAt - now;
        if (remainingMs > 0) {
          const remainingMin = Math.ceil(remainingMs / 60 / 1000);
          return Response.json({
            error: `Too many failed login attempts. Please try again in ${remainingMin} minute(s).`,
          }, { status: 429 });
        }
      }

      let admins;
      try {
        admins = await base44.asServiceRole.entities.PlatformAdmin.filter(
          { email: normalizedEmail }, undefined, 1, 0
        );
      } catch {
        return Response.json({ error: 'Authentication service unavailable' }, { status: 500 });
      }
      if (!admins || admins.length === 0) {
        return Response.json({ error: 'Invalid email or password' }, { status: 401 });
      }
      const admin = admins[0];
      if (admin.status !== 'active') {
        return Response.json({ error: 'Account is not active. Contact the platform owner.' }, { status: 403 });
      }
      let passwordValid;
      try {
        passwordValid = await bcrypt.compare(password, admin.password);
      } catch {
        return Response.json({ error: 'Authentication service unavailable' }, { status: 500 });
      }
      if (!passwordValid) {
        waitUntil(logActivity(base44, {
          admin_id: admin.id, admin_email: admin.email, admin_role: admin.role,
          action: 'login', description: 'Failed login (wrong password)',
          ip_address: ipAddress, user_agent: userAgent, result: 'failed',
        }));
        return Response.json({ error: 'Invalid email or password' }, { status: 401 });
      }
      // Update last login timestamp
      try {
        await base44.asServiceRole.entities.PlatformAdmin.update(admin.id, {
          last_login: new Date().toISOString(),
        });
      } catch { /* non-blocking */ }
      waitUntil(logActivity(base44, {
        admin_id: admin.id, admin_email: admin.email, admin_role: admin.role,
        action: 'login', description: 'Successful login',
        ip_address: ipAddress, user_agent: userAgent, result: 'success',
      }));
      return Response.json({ admin: stripPassword(admin) });
    }

    // ── seedOwner (one-time bootstrap) ─────────────────────────────────
    if (action === 'seedOwner') {
      let existing;
      try {
        existing = await base44.asServiceRole.entities.PlatformAdmin.filter({}, undefined, 1, 0);
      } catch {
        return Response.json({ error: 'Service unavailable' }, { status: 500 });
      }
      if (existing && existing.length > 0) {
        return Response.json({ error: 'Platform already has administrators. Seeding is disabled.' }, { status: 403 });
      }
      const { email, password, full_name } = body;
      if (!email || !password || !full_name) {
        return Response.json({ error: 'Email, password, and full name are required' }, { status: 400 });
      }
      if (password.length < 8) {
        return Response.json({ error: 'Password must be at least 8 characters' }, { status: 400 });
      }
      const normalizedEmail = email.toLowerCase().trim();
      let hash;
      try {
        const salt = await bcrypt.genSalt(10);
        hash = await bcrypt.hash(password, salt);
      } catch {
        return Response.json({ error: 'Password hashing failed' }, { status: 500 });
      }
      let owner;
      try {
        owner = await base44.asServiceRole.entities.PlatformAdmin.create({
          full_name: full_name.trim(),
          email: normalizedEmail,
          password: hash,
          role: 'OWNER',
          status: 'active',
          two_factor_enabled: false,
        });
      } catch (e) {
        return Response.json({ error: 'Failed to create owner: ' + e.message }, { status: 500 });
      }
      waitUntil(logActivity(base44, {
        admin_id: owner.id, admin_email: owner.email, admin_role: 'OWNER',
        action: 'seed_owner', description: 'Initial OWNER account seeded',
        ip_address: ipAddress, user_agent: userAgent, result: 'success',
      }));
      return Response.json({ admin: stripPassword(owner) });
    }

    // ── changePassword ─────────────────────────────────────────────────
    if (action === 'changePassword') {
      const { admin_id, current_password, new_password } = body;
      if (!admin_id || !current_password || !new_password) {
        return Response.json({ error: 'Missing required fields' }, { status: 400 });
      }
      if (new_password.length < 8) {
        return Response.json({ error: 'New password must be at least 8 characters' }, { status: 400 });
      }
      let admin;
      try {
        admin = await base44.asServiceRole.entities.PlatformAdmin.get(admin_id);
      } catch {
        return Response.json({ error: 'Admin not found' }, { status: 404 });
      }
      if (!admin) return Response.json({ error: 'Admin not found' }, { status: 404 });
      let passwordValid;
      try {
        passwordValid = await bcrypt.compare(current_password, admin.password);
      } catch {
        return Response.json({ error: 'Service unavailable' }, { status: 500 });
      }
      if (!passwordValid) {
        return Response.json({ error: 'Current password is incorrect' }, { status: 401 });
      }
      let hash;
      try {
        const salt = await bcrypt.genSalt(10);
        hash = await bcrypt.hash(new_password, salt);
      } catch {
        return Response.json({ error: 'Password hashing failed' }, { status: 500 });
      }
      try {
        await base44.asServiceRole.entities.PlatformAdmin.update(admin_id, { password: hash });
      } catch (e) {
        return Response.json({ error: 'Failed to update password: ' + e.message }, { status: 500 });
      }
      waitUntil(logActivity(base44, {
        admin_id: admin.id, admin_email: admin.email, admin_role: admin.role,
        action: 'change_password', description: 'Password changed',
        ip_address: ipAddress, user_agent: userAgent, result: 'success',
      }));
      return Response.json({ success: true });
    }

    // ── resetPassword (OWNER only — set new password for any admin) ────
    if (action === 'resetPassword') {
      const { requester_id, admin_id, new_password } = body;
      if (!admin_id || !new_password) {
        return Response.json({ error: 'Missing required fields' }, { status: 400 });
      }
      if (new_password.length < 8) {
        return Response.json({ error: 'New password must be at least 8 characters' }, { status: 400 });
      }
      const requester = await verifyRequester(base44, requester_id, true);
      if (!requester) {
        return Response.json({ error: 'Unauthorized: Only OWNER can reset passwords' }, { status: 403 });
      }
      let admin;
      try {
        admin = await base44.asServiceRole.entities.PlatformAdmin.get(admin_id);
      } catch {
        return Response.json({ error: 'Admin not found' }, { status: 404 });
      }
      if (!admin) return Response.json({ error: 'Admin not found' }, { status: 404 });
      let hash;
      try {
        const salt = await bcrypt.genSalt(10);
        hash = await bcrypt.hash(new_password, salt);
      } catch {
        return Response.json({ error: 'Password hashing failed' }, { status: 500 });
      }
      try {
        await base44.asServiceRole.entities.PlatformAdmin.update(admin_id, { password: hash });
      } catch (e) {
        return Response.json({ error: 'Failed to update password: ' + e.message }, { status: 500 });
      }
      waitUntil(logActivity(base44, {
        admin_id: requester.id, admin_email: requester.email, admin_role: requester.role,
        action: 'reset_password', target_id: admin_id, target_email: admin.email,
        description: 'Password reset for ' + admin.email,
        ip_address: ipAddress, user_agent: userAgent, result: 'success',
      }));
      return Response.json({ success: true });
    }

    // ── createAdmin (OWNER only) ───────────────────────────────────────
    if (action === 'createAdmin') {
      const { requester_id, email, password, full_name, role } = body;
      const requester = await verifyRequester(base44, requester_id, true);
      if (!requester) {
        return Response.json({ error: 'Unauthorized: Only OWNER can create admins' }, { status: 403 });
      }
      if (!email || !password || !full_name || !role) {
        return Response.json({ error: 'Missing required fields' }, { status: 400 });
      }
      if (!VALID_ROLES.includes(role)) {
        return Response.json({ error: 'Invalid role' }, { status: 400 });
      }
      if (password.length < 8) {
        return Response.json({ error: 'Password must be at least 8 characters' }, { status: 400 });
      }
      const normalizedEmail = email.toLowerCase().trim();
      // Check uniqueness — fail-safe (reject on error)
      let existing;
      try {
        existing = await base44.asServiceRole.entities.PlatformAdmin.filter(
          { email: normalizedEmail }, undefined, 1, 0
        );
      } catch {
        return Response.json({ error: 'Unable to verify email uniqueness' }, { status: 500 });
      }
      if (existing && existing.length > 0) {
        return Response.json({ error: 'Email already exists' }, { status: 409 });
      }
      let hash;
      try {
        const salt = await bcrypt.genSalt(10);
        hash = await bcrypt.hash(password, salt);
      } catch {
        return Response.json({ error: 'Password hashing failed' }, { status: 500 });
      }
      let newAdmin;
      try {
        newAdmin = await base44.asServiceRole.entities.PlatformAdmin.create({
          full_name: full_name.trim(),
          email: normalizedEmail,
          password: hash,
          role,
          status: 'active',
          two_factor_enabled: false,
        });
      } catch (e) {
        return Response.json({ error: 'Failed to create admin: ' + e.message }, { status: 500 });
      }
      waitUntil(logActivity(base44, {
        admin_id: requester.id, admin_email: requester.email, admin_role: requester.role,
        action: 'create_admin', target_id: newAdmin.id, target_email: newAdmin.email,
        description: 'Created ' + role + ' admin: ' + full_name,
        ip_address: ipAddress, user_agent: userAgent, result: 'success',
      }));
      return Response.json({ admin: stripPassword(newAdmin) });
    }

    // ── listAdmins (any active PlatformAdmin) ──────────────────────────
    if (action === 'listAdmins') {
      const { requester_id } = body;
      const requester = await verifyRequester(base44, requester_id, false);
      if (!requester) {
        return Response.json({ error: 'Unauthorized' }, { status: 403 });
      }
      let admins;
      try {
        admins = await base44.asServiceRole.entities.PlatformAdmin.list('-created_date', 200);
      } catch {
        return Response.json({ error: 'Service unavailable' }, { status: 500 });
      }
      return Response.json({ admins: (admins || []).map(stripPassword) });
    }

    // ── updateAdmin (OWNER only) ──────────────────────────────────────
    if (action === 'updateAdmin') {
      const { requester_id, admin_id, updates } = body;
      if (!admin_id || !updates) {
        return Response.json({ error: 'Missing required fields' }, { status: 400 });
      }
      const requester = await verifyRequester(base44, requester_id, true);
      if (!requester) {
        return Response.json({ error: 'Unauthorized: Only OWNER can update admins' }, { status: 403 });
      }
      // Whitelist allowed fields — prevent email changes and role tampering
      const safeUpdates = {};
      if (updates.full_name !== undefined) safeUpdates.full_name = String(updates.full_name).trim();
      if (updates.role !== undefined) {
        if (!VALID_ROLES.includes(updates.role)) {
          return Response.json({ error: 'Invalid role' }, { status: 400 });
        }
        safeUpdates.role = updates.role;
      }
      if (updates.status !== undefined) {
        if (!VALID_STATUSES.includes(updates.status)) {
          return Response.json({ error: 'Invalid status' }, { status: 400 });
        }
        safeUpdates.status = updates.status;
      }
      if (updates.profile_photo !== undefined) safeUpdates.profile_photo = updates.profile_photo;
      if (updates.two_factor_enabled !== undefined) safeUpdates.two_factor_enabled = Boolean(updates.two_factor_enabled);
      // Email changes are NOT allowed through this action — prevents identity tampering
      let updated;
      try {
        updated = await base44.asServiceRole.entities.PlatformAdmin.update(admin_id, safeUpdates);
      } catch (e) {
        return Response.json({ error: 'Failed to update admin: ' + e.message }, { status: 500 });
      }
      waitUntil(logActivity(base44, {
        admin_id: requester.id, admin_email: requester.email, admin_role: requester.role,
        action: 'update_admin', target_id: admin_id,
        description: 'Updated admin: ' + JSON.stringify(safeUpdates),
        ip_address: ipAddress, user_agent: userAgent, result: 'success',
      }));
      return Response.json({ admin: stripPassword(updated) });
    }

    // ── deleteAdmin (OWNER only, no self-deletion) ─────────────────────
    if (action === 'deleteAdmin') {
      const { requester_id, admin_id } = body;
      if (!admin_id) {
        return Response.json({ error: 'Missing admin_id' }, { status: 400 });
      }
      const requester = await verifyRequester(base44, requester_id, true);
      if (!requester) {
        return Response.json({ error: 'Unauthorized: Only OWNER can delete admins' }, { status: 403 });
      }
      if (requester_id === admin_id) {
        return Response.json({ error: 'Cannot delete your own account' }, { status: 400 });
      }
      try {
        await base44.asServiceRole.entities.PlatformAdmin.delete(admin_id);
      } catch (e) {
        return Response.json({ error: 'Failed to delete admin: ' + e.message }, { status: 500 });
      }
      waitUntil(logActivity(base44, {
        admin_id: requester.id, admin_email: requester.email, admin_role: requester.role,
        action: 'delete_admin', target_id: admin_id,
        description: 'Deleted admin account',
        ip_address: ipAddress, user_agent: userAgent, result: 'success',
      }));
      return Response.json({ success: true });
    }

    // ── getAuditLogs (OWNER, PLATFORM_ADMIN, AUDITOR) ──────────────────
    if (action === 'getAuditLogs') {
      const { requester_id, limit } = body;
      const requester = await verifyRequester(base44, requester_id, false);
      if (!requester) {
        return Response.json({ error: 'Unauthorized' }, { status: 403 });
      }
      if (!['OWNER', 'PLATFORM_ADMIN', 'AUDITOR'].includes(requester.role)) {
        return Response.json({ error: 'Insufficient permissions to view audit logs' }, { status: 403 });
      }
      let logs;
      try {
        logs = await base44.asServiceRole.entities.PlatformActivityLog.list('-created_date', limit || 100);
      } catch {
        return Response.json({ error: 'Service unavailable' }, { status: 500 });
      }
      return Response.json({ logs: logs || [] });
    }

    return Response.json({ error: 'Unknown action: ' + action }, { status: 400 });
  } catch (error) {
    return Response.json({ error: error.message || 'Internal server error' }, { status: 500 });
  }
}