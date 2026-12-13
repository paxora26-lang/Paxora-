import { createClientFromRequest } from 'npm:@base44/sdk@0.8.40';
import { waitUntil } from "base44:runtime";
import { syncToSupabase } from "../../shared/supabaseSync.ts";

// ───────────────────────────────────────────────────────────────────────
// Multi-tenant security for the Fees / financial data path.
//
// The school_id used to scope every query here is resolved SERVER-SIDE
// from the verified admin's own SchoolUser record — it is NEVER trusted
// from the request body or the browser.  This closes the path where a
// crafted direct API call could bypass the client-side data proxy and
// reach another school's payment records.
//
// Pattern mirrors manageRewards (the existing server-verified finance path).
// ───────────────────────────────────────────────────────────────────────

async function verifyAdmin(svc, adminId) {
  if (!adminId) return null;
  try {
    const users = await svc.entities.SchoolUser.filter({ id: adminId });
    if (!users.length) return null;
    const u = users[0];
    if (u.role !== 'admin') return null;
    if (u.account_status === 'suspended' || u.account_status === 'disabled') return null;
    return u;
  } catch { return null; }
}

// Paginate through every payment for the school — no truncation ceiling.
async function listAllPayments(svc, schoolId) {
  let skip = 0;
  let all = [];
  const BATCH = 1000;
  while (true) {
    const page = await svc.entities.Payment.filter(
      { school_id: schoolId },
      '-created_date',
      BATCH,
      skip
    );
    all = all.concat(page);
    if (!page.length || page.length < BATCH) break;
    skip += BATCH;
  }
  return all;
}

export default async function(req) {
  try {
    const base44 = createClientFromRequest(req);
    const svc = base44.asServiceRole;
    const body = await req.json();
    const { action, admin_user_id } = body;

    const admin = await verifyAdmin(svc, admin_user_id);
    if (!admin) {
      return Response.json({ error: 'Admin access required' }, { status: 403 });
    }
    const schoolId = admin.school_id;

    // ── LIST: all payments for this school ──────────────────────────────
    if (action === 'list') {
      const payments = await listAllPayments(svc, schoolId);
      return Response.json({ payments });
    }

    // ── SAVE: create or update an invoice (school_id forced server-side) ─
    if (action === 'save') {
      const { payment_id, data } = body;
      if (!data || !data.student_id) {
        return Response.json({ error: 'Missing required invoice fields' }, { status: 400 });
      }
      if (payment_id) {
        const existing = await svc.entities.Payment.filter({ id: payment_id, school_id: schoolId });
        if (!existing.length) {
          return Response.json({ error: 'Invoice not found in your school' }, { status: 404 });
        }
        const { school_id, branch_id, ...updateData } = data;
        await svc.entities.Payment.update(payment_id, { ...updateData, school_id: schoolId });
        waitUntil(syncToSupabase('Payment', 'update', { id: payment_id, ...updateData, school_id: schoolId }));
        return Response.json({ success: true });
      }
      const { school_id, branch_id, ...createData } = data;
      const payment = await svc.entities.Payment.create({ ...createData, school_id: schoolId });
      waitUntil(syncToSupabase('Payment', 'insert', payment));
      return Response.json({ success: true });
    }

    // ── BULK CREATE: invoices for a class (school_id forced server-side) ──
    if (action === 'bulk_create') {
      const { invoices } = body;
      if (!Array.isArray(invoices) || !invoices.length) {
        return Response.json({ error: 'No invoices provided' }, { status: 400 });
      }
      const BATCH = 25;
      const created = [];
      for (let i = 0; i < invoices.length; i += BATCH) {
        const batch = await Promise.all(invoices.slice(i, i + BATCH).map((inv) => {
          const { school_id, branch_id, ...rest } = inv;
          return svc.entities.Payment.create({ ...rest, school_id: schoolId });
        }));
        created.push(...batch);
      }
      if (created.length > 0) waitUntil(syncToSupabase('Payment', 'bulkInsert', created));
      return Response.json({ success: true, count: invoices.length });
    }

    // ── DELETE: verify ownership before deleting ────────────────────────
    if (action === 'delete') {
      const { payment_id } = body;
      if (!payment_id) return Response.json({ error: 'Missing payment_id' }, { status: 400 });
      const existing = await svc.entities.Payment.filter({ id: payment_id, school_id: schoolId });
      if (!existing.length) {
        return Response.json({ error: 'Invoice not found in your school' }, { status: 404 });
      }
      await svc.entities.Payment.delete(payment_id);
      waitUntil(syncToSupabase('Payment', 'delete', { id: payment_id }));
      return Response.json({ success: true });
    }

    // ── RECORD PAYMENT: update paid amount / status (verified ownership) ──
    if (action === 'record_payment') {
      const { payment_id, amount_paid, status, payment_method, payment_date, notes } = body;
      if (!payment_id) return Response.json({ error: 'Missing payment_id' }, { status: 400 });
      const existing = await svc.entities.Payment.filter({ id: payment_id, school_id: schoolId });
      if (!existing.length) {
        return Response.json({ error: 'Invoice not found in your school' }, { status: 404 });
      }
      await svc.entities.Payment.update(payment_id, {
        amount_paid: Number(amount_paid),
        status,
        payment_method,
        payment_date,
        notes,
      });
      waitUntil(syncToSupabase('Payment', 'update', { id: payment_id, amount_paid: Number(amount_paid), status, payment_method, payment_date, notes }));
      return Response.json({ success: true });
    }

    return Response.json({ error: 'Unknown action' }, { status: 400 });
  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
}