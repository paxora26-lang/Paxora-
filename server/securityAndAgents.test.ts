import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_SAFE_SELECT,
  buildSearchParam,
  combineOrParams,
  parseContentRangeTotal,
} from '../src/lib/supabaseQueryHelpers.js';
import { tenantKey, clearTenantClientState } from '../src/lib/tenantCache.js';
import {
  formatCentralSenderHeader,
  computeNextRetryDelayMinutes,
  canConsumeEmailQuota,
  resolveEmailTransport,
  shouldResetDailyQuota,
} from './services/emailService.ts';
import {
  getAllowedToolsForUser,
  canConfirmPendingAction,
  evaluateAiDailyQuota,
} from './services/aiAgentService.ts';
import type { AuthUserContext } from './supabase.ts';

test('DEFAULT_SAFE_SELECT omits sensitive password and reset columns', () => {
  assert.equal(DEFAULT_SAFE_SELECT.SchoolUser.includes('password'), false);
  assert.equal(DEFAULT_SAFE_SELECT.PlatformAdmin.includes('password'), false);
  assert.equal(DEFAULT_SAFE_SELECT.PlatformAdmin.includes('reset_token'), false);
});

test('buildSearchParam, combineOrParams, and parseContentRangeTotal compose safe PostgREST queries', () => {
  assert.equal(
    buildSearchParam('Ada, O.', ['full_name', 'email']),
    'or(full_name.ilike.*Ada%20%20O.*,email.ilike.*Ada%20%20O.*)'
  );
  assert.equal(buildSearchParam('   ', ['full_name']), null);

  assert.equal(combineOrParams([null, 'or(status.eq.active,status.is.null)']), 'or=(status.eq.active,status.is.null)');
  assert.equal(
    combineOrParams(['or(status.eq.active,status.is.null)', 'or(full_name.ilike.*Ada*)']),
    'and=(or(status.eq.active,status.is.null),or(full_name.ilike.*Ada*))'
  );

  assert.equal(parseContentRangeTotal('0-24/312'), 312);
  assert.equal(parseContentRangeTotal('*/0'), 0);
  assert.equal(parseContentRangeTotal(null, 5), 5);
});

test('tenantKey isolates cache keys by schoolId and clearTenantClientState clears query client & storage', () => {
  assert.deepEqual(tenantKey('sch-A', 'students', 1), ['tenant', 'sch-A', 'students', 1]);
  assert.notDeepEqual(tenantKey('sch-A', 'students'), tenantKey('sch-B', 'students'));
  assert.deepEqual(tenantKey(null, 'settings'), ['tenant', 'none', 'settings']);

  let cleared = false;
  clearTenantClientState({
    clear: () => {
      cleared = true;
    },
  });
  assert.equal(cleared, true);
});

test('Central email formatting, daily quota reset, retry backoff, and transport resolution', () => {
  assert.equal(
    formatCentralSenderHeader('Bright Future High', 'noreply@paxoraedu.com'),
    '"Bright Future High via PaxoraEdu" <noreply@paxoraedu.com>'
  );
  assert.equal(
    formatCentralSenderHeader('Paxora Academy', 'noreply@paxoraedu.com'),
    '"Paxora Academy" <noreply@paxoraedu.com>'
  );

  assert.equal(computeNextRetryDelayMinutes(0), 2);
  assert.equal(computeNextRetryDelayMinutes(1), 10);
  assert.equal(computeNextRetryDelayMinutes(2), 30);

  assert.equal(shouldResetDailyQuota('2026-12-12', '2026-12-13'), true);
  assert.equal(shouldResetDailyQuota('2026-12-13', '2026-12-13'), false);

  assert.deepEqual(
    canConsumeEmailQuota({ daily_limit: 500, emails_sent_today: 500, quota_reset_date: '2026-12-12' }, '2026-12-13'),
    { allowed: true, sentToday: 0, limit: 500 }
  );
  assert.deepEqual(
    canConsumeEmailQuota({ daily_limit: 500, emails_sent_today: 500, quota_reset_date: '2026-12-13' }, '2026-12-13'),
    { allowed: false, sentToday: 500, limit: 500 }
  );

  const prevResend = process.env.RESEND_API_KEY;
  process.env.RESEND_API_KEY = 're_test_key';
  assert.equal(resolveEmailTransport('central'), 'resend');
  assert.equal(resolveEmailTransport('gmail_workspace', 'tok_abc'), 'gmail_workspace');
  if (prevResend === undefined) delete process.env.RESEND_API_KEY;
  else process.env.RESEND_API_KEY = prevResend;
});

test('AI agent tool gating enforces role boundaries and cross-tenant confirmation rules', () => {
  const adminUser: AuthUserContext = {
    authUserId: 'auth-1',
    email: 'admin@school1.com',
    isPlatformAdmin: false,
    platformRole: null,
    platformAdminId: null,
    schoolId: 'school-1',
    schoolUserId: 'su-1',
    role: 'admin',
    staffRole: null,
    branchId: null,
    fullName: 'Principal Jane',
    hasBranches: false,
    accessToken: 'test-token',
  };

  const studentUser: AuthUserContext = {
    ...adminUser,
    authUserId: 'auth-2',
    schoolUserId: 'su-2',
    role: 'student',
    fullName: 'Student Bob',
  };

  const superAdminUser: AuthUserContext = {
    authUserId: 'auth-sa',
    email: 'owner@paxora.edu',
    isPlatformAdmin: true,
    platformRole: 'OWNER',
    platformAdminId: 'pa-1',
    schoolId: null,
    schoolUserId: null,
    role: 'superadmin',
    staffRole: null,
    branchId: null,
    fullName: 'Platform Owner',
    hasBranches: false,
    accessToken: 'test-sa-token',
  };

  const studentTools = getAllowedToolsForUser(studentUser, 'school');
  assert.deepEqual(studentTools, ['getStudentPerformance', 'getRecentMessages']);
  assert.equal(getAllowedToolsForUser(studentUser, 'superadmin').length, 0);

  const adminTools = getAllowedToolsForUser(adminUser, 'school');
  assert.equal(adminTools.includes('proposeFeeReminder'), true);
  assert.equal(adminTools.includes('getPlatformSummary'), false);

  const opsTools = getAllowedToolsForUser(superAdminUser, 'superadmin');
  assert.equal(opsTools.includes('getPlatformSummary'), true);
  assert.equal(opsTools.includes('proposeEmailQueueDrain'), true);

  const futureExpiry = new Date(Date.now() + 60_000).toISOString();
  const pastExpiry = new Date(Date.now() - 60_000).toISOString();

  assert.equal(
    canConfirmPendingAction(
      { user_id: 'su-1', school_id: 'school-1', portal_scope: 'school', status: 'pending', expires_at: futureExpiry },
      adminUser
    ).ok,
    true
  );

  // Cross-user / cross-tenant / expired / executed checks
  assert.equal(
    canConfirmPendingAction(
      { user_id: 'su-99', school_id: 'school-1', portal_scope: 'school', status: 'pending', expires_at: futureExpiry },
      adminUser
    ).ok,
    false
  );
  assert.equal(
    canConfirmPendingAction(
      { user_id: 'su-1', school_id: 'school-OTHER', portal_scope: 'school', status: 'pending', expires_at: futureExpiry },
      adminUser
    ).ok,
    false
  );
  assert.equal(
    canConfirmPendingAction(
      { user_id: 'su-1', school_id: 'school-1', portal_scope: 'school', status: 'pending', expires_at: pastExpiry },
      adminUser
    ).ok,
    false
  );
  assert.equal(
    canConfirmPendingAction(
      { user_id: 'su-1', school_id: 'school-1', portal_scope: 'school', status: 'executed', expires_at: futureExpiry },
      adminUser
    ).ok,
    false
  );

  assert.deepEqual(evaluateAiDailyQuota(200, 200, '2026-12-13', '2026-12-13'), {
    allowed: false,
    currentCount: 200,
    limit: 200,
  });
  assert.deepEqual(evaluateAiDailyQuota(200, 200, '2026-12-12', '2026-12-13'), {
    allowed: true,
    currentCount: 0,
    limit: 200,
  });
});
