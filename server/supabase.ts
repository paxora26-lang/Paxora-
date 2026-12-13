import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { Request, Response, NextFunction } from 'express';

const DEFAULT_SUPABASE_URL = 'https://ufrfgzyejlewkjvlnzib.supabase.co';
const DEFAULT_SUPABASE_ANON_KEY =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InVmcmZnenllamxld2tqdmxuemliIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODYyOTAwNzAsImV4cCI6MjEwMTg2NjA3MH0.6SMZxhs67ngXuuXbOy9iFheJzC-6Mzrei1gX_iWR_kA';

export const SUPABASE_URL = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || DEFAULT_SUPABASE_URL;
export const SUPABASE_ANON_KEY =
  process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || DEFAULT_SUPABASE_ANON_KEY;
export const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';

export function isServiceRoleConfigured(): boolean {
  return Boolean(SUPABASE_SERVICE_ROLE_KEY.trim());
}

let cachedAnonClient: SupabaseClient | null = null;
let cachedAdminClient: SupabaseClient | null = null;

export function createSupabaseAnonClient(): SupabaseClient {
  if (!cachedAnonClient) {
    cachedAnonClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
      realtime: { enabled: false },
    });
  }
  return cachedAnonClient;
}

export function createSupabaseAdminClient(): SupabaseClient | null {
  if (!isServiceRoleConfigured()) return null;
  if (!cachedAdminClient) {
    cachedAdminClient = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
      auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
      realtime: { enabled: false },
    });
  }
  return cachedAdminClient;
}

export function createSupabaseUserClient(accessToken: string): SupabaseClient {
  return createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
    realtime: { enabled: false },
    global: {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    },
  });
}

export interface VerifiedAuthUser {
  authUserId: string;
  email: string;
  role: string;
  staffRole: string | null;
  schoolId: string | null;
  branchId: string | null;
  schoolUserId: string | null;
  fullName: string | null;
  hasBranches: boolean;
  isPlatformAdmin: boolean;
  platformRole: string | null;
  platformAdminId: string | null;
  accessToken: string;
}

export type AuthUserContext = VerifiedAuthUser;

export interface AuthenticatedRequest extends Request {
  authUser?: VerifiedAuthUser;
}

export function extractBearerToken(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  return token || null;
}

export async function verifySupabaseToken(accessToken: string): Promise<VerifiedAuthUser | null> {
  if (!accessToken) return null;
  const adminClient = createSupabaseAdminClient();
  const client = adminClient || createSupabaseAnonClient();
  const { data, error } = await client.auth.getUser(accessToken);
  if (error || !data?.user) return null;

  const user = data.user;
  const appMeta = (user.app_metadata || {}) as Record<string, unknown>;

  let schoolUserId = typeof appMeta.school_user_id === 'string' ? appMeta.school_user_id : null;
  let schoolId = typeof appMeta.school_id === 'string' ? appMeta.school_id : null;
  let role = typeof appMeta.role === 'string' ? appMeta.role : 'user';
  let staffRole = typeof appMeta.staff_role === 'string' ? appMeta.staff_role : null;
  let branchId = typeof appMeta.branch_id === 'string' ? appMeta.branch_id : null;
  let fullName = typeof appMeta.full_name === 'string' ? appMeta.full_name : null;
  let hasBranches = Boolean(appMeta.has_branches);
  let isPlatformAdmin = Boolean(appMeta.is_platform_admin);
  let platformRole = typeof appMeta.platform_role === 'string' ? appMeta.platform_role : null;
  let platformAdminId = typeof appMeta.platform_admin_id === 'string' ? appMeta.platform_admin_id : null;

  if (adminClient) {
    if (isPlatformAdmin || platformAdminId) {
      const { data: pa } = await adminClient
        .from('platform_admin')
        .select('id,email,full_name,role,status')
        .eq(platformAdminId ? 'id' : 'auth_user_id', platformAdminId || user.id)
        .limit(1)
        .maybeSingle();
      if (!pa || pa.status !== 'active') return null;
      platformAdminId = pa.id;
      platformRole = pa.role;
      fullName = pa.full_name || fullName;
      isPlatformAdmin = true;
    } else if (schoolUserId || schoolId) {
      const { data: su } = await adminClient
        .from('school_user')
        .select('id,school_id,role,staff_role,full_name,account_status,has_branches')
        .eq(schoolUserId ? 'id' : 'auth_user_id', schoolUserId || user.id)
        .limit(1)
        .maybeSingle();
      if (!su) {
        return null;
      }
      if (su.account_status === 'suspended' || su.account_status === 'disabled') {
        return null;
      }
      schoolUserId = su.id;
      schoolId = su.school_id;
      role = su.role;
      staffRole = su.staff_role || null;
      fullName = su.full_name || fullName;
      hasBranches = Boolean(su.has_branches ?? hasBranches);
    }
  } else {
    // When service-role admin client is absent, trust ONLY server-signed app_metadata
    // or an RLS-verified active row in platform_admin — NEVER user-editable user_metadata.
    if (!isPlatformAdmin) {
      try {
        const userClient = createSupabaseUserClient(accessToken);
        const { data: pa } = await userClient
          .from('platform_admin')
          .select('id,email,full_name,role,status')
          .or(`auth_user_id.eq.${user.id},email.eq.${user.email || ''}`)
          .limit(1)
          .maybeSingle();
        if (pa && pa.status === 'active') {
          isPlatformAdmin = true;
          platformRole = pa.role || platformRole || 'PLATFORM_ADMIN';
          platformAdminId = pa.id;
          fullName = pa.full_name || fullName;
        }
      } catch {
        // non-blocking
      }
    }
  }

  return {
    authUserId: user.id,
    email: user.email || '',
    role,
    staffRole,
    schoolId,
    branchId,
    schoolUserId,
    fullName,
    hasBranches,
    isPlatformAdmin,
    platformRole,
    platformAdminId,
    accessToken,
  };
}

export async function requireAuthUser(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const token = extractBearerToken(req);
  if (!token) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  const verified = await verifySupabaseToken(token);
  if (!verified) {
    res.status(401).json({ error: 'Invalid or expired authentication session' });
    return;
  }
  req.authUser = verified;
  next();
}
