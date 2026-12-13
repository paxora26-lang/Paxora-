import test from 'node:test';
import assert from 'node:assert/strict';
import {
  loginFormSchema,
  platformLoginFormSchema,
  passwordResetFormSchema,
  createStaffFormSchema,
  createStudentFormSchema,
  createParentFormSchema,
  paymentRecordSchema,
  eNoteFormSchema,
} from './schemas.js';
import { escapeHtml, sanitizeHtml, stripHtmlToText, sanitizeUrl, sanitizeCssColor } from './htmlUtils.js';
import { canAccessPath, canSeeMenuPath, isAccountBlocked } from './permissions.js';
import { createRateLimiter } from '../../server/rateLimit.ts';

test('Zod login and reset schemas accept valid input and reject malformed payloads', () => {
  assert.equal(loginFormSchema.safeParse({ login_id: 'ADM-001', password: 'secret' }).success, true);
  assert.equal(loginFormSchema.safeParse({ login_id: '  ', password: 'secret' }).success, false);

  assert.equal(platformLoginFormSchema.safeParse({ email: 'owner@paxora.edu', password: 'pw' }).success, true);
  assert.equal(platformLoginFormSchema.safeParse({ email: 'not-an-email', password: 'pw' }).success, false);

  assert.equal(passwordResetFormSchema.safeParse({ email: 'admin@school.com' }).success, true);
  assert.equal(passwordResetFormSchema.safeParse({ email: 'bad' }).success, false);
});

test('Zod admin creation and payment schemas validate role/numeric invariants', () => {
  assert.equal(
    createStaffFormSchema.safeParse({
      full_name: 'Ada Lovelace',
      email: 'ada@school.edu',
      gmail: 'ada@gmail.com',
      password: 'password123',
    }).success,
    true
  );
  assert.equal(
    createStaffFormSchema.safeParse({
      full_name: 'A',
      email: 'bad-email',
      password: '123',
    }).success,
    false
  );

  assert.equal(
    createStudentFormSchema.safeParse({
      full_name: 'Chidi Obi',
      admission_number: 'SCH/2026/001',
      class_id: 'cls-1',
      section: 'Senior Secondary',
      password: 'password123',
    }).success,
    true
  );
  assert.equal(
    createStudentFormSchema.safeParse({
      full_name: 'Chidi Obi',
      admission_number: 'SCH/2026/001',
      class_id: 'cls-1',
      section: 'InvalidSection',
      password: 'password123',
    }).success,
    false
  );

  assert.equal(
    createParentFormSchema.safeParse({
      full_name: 'Ngozi Obi',
      email: 'ngozi@school.edu',
      password: 'password123',
    }).success,
    true
  );

  assert.equal(
    paymentRecordSchema.safeParse({ amount: 15000, payment_method: 'bank_transfer' }).success,
    true
  );
  assert.equal(
    paymentRecordSchema.safeParse({ amount: -10, payment_method: 'cash' }).success,
    false
  );

  assert.equal(
    eNoteFormSchema.safeParse({ title: 'Week 1', subject: 'Physics', content: '<p>Kinematics</p>' }).success,
    true
  );
});

test('HTML sanitization neutralizes XSS scripts, event handlers, and javascript URIs', () => {
  const dirty = '<p>Hello <strong>World</strong></p><script>alert(1)</script><img src=x onerror="alert(1)"><svg onload=alert(1)></svg><a href="javascript:alert(1)">click</a>';
  const clean = sanitizeHtml(dirty);

  assert.equal(clean.includes('<script'), false);
  assert.equal(clean.includes('onerror'), false);
  assert.equal(clean.includes('onload'), false);
  assert.equal(clean.includes('javascript:'), false);
  assert.equal(clean.includes('<strong>World</strong>'), true);

  assert.equal(stripHtmlToText('<p>First   <strong>Line</strong></p>'), 'First Line');
  assert.equal(escapeHtml('<script>"test"</script>'), '&lt;script&gt;&quot;test&quot;&lt;/script&gt;');

  assert.equal(sanitizeUrl('javascript:alert(1)'), '');
  assert.equal(sanitizeUrl('//evil.example.com/x.png'), '');
  assert.equal(sanitizeUrl('https://cdn.example.com/doc.pdf'), 'https://cdn.example.com/doc.pdf');
  assert.equal(sanitizeCssColor('#1a3c6e'), '#1a3c6e');
  assert.equal(sanitizeCssColor('url(javascript:alert(1))', '#000'), '#000');
});

test('Permission helpers enforce role boundaries, vice-admin restrictions, and account status blocking', () => {
  assert.equal(canAccessPath('admin', null, '/admin/settings'), true);
  assert.equal(canAccessPath('admin', 'vice_admin', '/admin/settings'), false);
  assert.equal(canAccessPath('staff', 'librarian', '/staff/library'), true);
  assert.equal(canAccessPath('staff', 'librarian', '/staff/payments'), false);

  assert.equal(canSeeMenuPath('admin', null, '/admin/cbt', 'plan_a', false), false);
  assert.equal(canSeeMenuPath('admin', null, '/admin/cbt', 'plan_b', false), true);
  assert.equal(canSeeMenuPath('admin', null, '/admin/branches', 'plan_b', false), false);

  assert.equal(isAccountBlocked('suspended'), true);
  assert.equal(isAccountBlocked('disabled'), true);
  assert.equal(isAccountBlocked('active'), false);
});

test('Rate limiter allows requests within quota, blocks burst with 429 + Retry-After, and isolates keys', () => {
  const limiter = createRateLimiter({ windowMs: 10000, maxRequests: 2 });

  const runReq = (ip: string) => {
    let nextCalled = false;
    let statusCode = 200;
    let jsonBody: unknown = null;
    const headers: Record<string, string> = {};

    const req = { ip, socket: { remoteAddress: ip } } as any;
    const res = {
      setHeader(k: string, v: string) {
        headers[k] = v;
      },
      status(code: number) {
        statusCode = code;
        return res;
      },
      json(body: unknown) {
        jsonBody = body;
        return res;
      },
    } as any;

    limiter(req, res, () => {
      nextCalled = true;
    });

    return { nextCalled, statusCode, jsonBody, headers };
  };

  assert.equal(runReq('10.0.0.1').nextCalled, true);
  assert.equal(runReq('10.0.0.1').nextCalled, true);

  const blocked = runReq('10.0.0.1');
  assert.equal(blocked.nextCalled, false);
  assert.equal(blocked.statusCode, 429);
  assert.ok(Number(blocked.headers['Retry-After']) >= 1);

  assert.equal(runReq('10.0.0.2').nextCalled, true);
});

test('Tenant domain resolution and plan expiration invariants compute deterministically', async () => {
  const { generateDomain, buildLoginId, splitLoginId } = await import('./loginDomain.js');
  const { isPlanExpired, computePlanExpiry, isFeatureAvailable } = await import('./planConfig.js');

  assert.equal(generateDomain('ACHS'), '@achs.com');
  assert.equal(generateDomain('  St. Paul - 2026 '), '@stpaul2026.com');
  assert.equal(generateDomain(''), '');

  assert.equal(buildLoginId('principal', 'ACHS'), 'principal@achs.com');
  assert.equal(buildLoginId('Jane.Doe', 'KGS'), 'jane.doe@kgs.com');

  assert.deepEqual(splitLoginId('teacher@achs.com'), { username: 'teacher', domain: '@achs.com' });
  assert.deepEqual(splitLoginId('plain-username'), { username: 'plain-username', domain: '' });

  // Plan expiry invariants
  assert.equal(isPlanExpired({ plan: 'none' }), false);
  assert.equal(isPlanExpired({ plan: 'plan_a', plan_expires_at: '2020-01-01T00:00:00Z' }), true);
  assert.equal(isPlanExpired({ plan: 'plan_b', plan_expires_at: '2099-01-01T00:00:00Z' }), false);

  const fallbackA = computePlanExpiry('plan_a', '2026-01-01T00:00:00.000Z');
  assert.ok(fallbackA && fallbackA.startsWith('2026-05-01'));

  // Feature availability under plan gates
  assert.equal(isFeatureAvailable({ plan: 'plan_a' }, 'inventory'), false);
  assert.equal(isFeatureAvailable({ plan: 'plan_b' }, 'inventory'), true);
  assert.equal(isFeatureAvailable({ plan: 'none' }, 'inventory'), true);
});

test('Mobile app-shell helpers compute greetings, destinations, and categorized nav groups', async () => {
  const { getTimeGreeting, getPortalDestinations, groupNavItems } = await import('./mobileNavGroups.js');

  assert.equal(getTimeGreeting('Alex Kovalenko', new Date('2026-04-01T09:00:00')), 'Good morning, Alex');
  assert.equal(getTimeGreeting('Ada Obi', new Date('2026-04-01T14:30:00')), 'Good afternoon, Ada');
  assert.equal(getTimeGreeting('Victor', new Date('2026-04-01T20:00:00')), 'Good evening, Victor');
  assert.equal(getTimeGreeting('', new Date('2026-04-01T08:00:00')), 'Good morning');

  assert.equal(getPortalDestinations('parent').notificationPath, '/parent/notifications');
  assert.equal(getPortalDestinations('superadmin').profilePath, '/superadmin/platform-settings');
  assert.equal(getPortalDestinations('admin').homePath, '/admin');

  const sampleAdminItems = [
    { path: '/admin/students', label: 'Students' },
    { path: '/admin/fees', label: 'Fees' },
    { path: '/admin/settings', label: 'Settings' },
    { path: '/admin/custom-extra', label: 'Extra' },
  ];
  const groups = groupNavItems('admin', sampleAdminItems);
  assert.equal(groups.length, 4);
  assert.equal(groups[0].title, 'People');
  assert.equal(groups[1].title, 'Finance & Operations');
  assert.equal(groups[2].title, 'Communication & Settings');
  assert.equal(groups[3].title, 'More');
  assert.equal(groups.reduce((sum, g) => sum + g.items.length, 0), sampleAdminItems.length);
});

