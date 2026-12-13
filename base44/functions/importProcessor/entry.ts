import { createClientFromRequest } from 'npm:@base44/sdk@0.8.40';
import { verifyAdmin } from '../../shared/schoolAuth.ts';
import { executeStudentBulkCreate } from '../../shared/bulkStudentImport.ts';
import { executeStaffBulkCreate } from '../../shared/bulkStaffImport.ts';
import { executeParentBulkCreate } from '../../shared/bulkParentImport.ts';

// ─────────────────────────────────────────────────────────────────────────
// IMPORT PROCESSOR WORKER
//
// Background job queue processor for bulk CSV imports.  Picks up pending
// ImportJob records and executes them with CONTROLLED CONCURRENCY — at most
// MAX_JOBS_PER_RUN jobs per invocation, processed sequentially so bcrypt
// CPU contention stays bounded even when 100+ schools submit imports at the
// same time.
//
// Triggered two ways:
//   1. On-demand: the frontend calls this function right after enqueuing
//      jobs, so processing starts immediately without waiting for the
//      next scheduler tick.
//   2. Scheduled: a cron schedule picks up any jobs that weren't processed
//      yet (e.g. if the user closed the tab after enqueuing).
//
// Each job's rows are chunked at 250 on the enqueue side, so one job =
// at most 250 rows of bcrypt hashing (~10s).  Five jobs per run = ~50s,
// well within the function timeout.
// ─────────────────────────────────────────────────────────────────────────

const MAX_JOBS_PER_RUN = 5;

export default async function(req) {
  try {
    const base44 = createClientFromRequest(req);
    const svc = base44.asServiceRole;

    // Fetch pending jobs across ALL schools (platform-wide queue).
    // Ordered by created_time so earlier submissions process first.
    const pendingJobs = await svc.entities.ImportJob.filter(
      { status: 'pending' },
      'created_time',
      MAX_JOBS_PER_RUN
    );

    if (!pendingJobs.length) {
      return Response.json({ success: true, processed: 0, message: 'No pending jobs' });
    }

    const results = { processed: 0, completed: 0, failed: 0, errors: [] };

    // Process jobs sequentially to bound CPU contention from bcrypt.
    for (const job of pendingJobs) {
      // Atomically claim the job: only transition pending → running.
      // updateMany with { status: 'pending' } is a no-op if another worker
      // already claimed it, preventing duplicate processing.  We use a
      // unique started_time as a claim token and re-read to confirm WE
      // were the one who set it.
      const claimTime = new Date().toISOString();
      try {
        await svc.entities.ImportJob.updateMany(
          { id: job.id, status: 'pending' },
          { $set: { status: 'running', started_time: claimTime } }
        );
      } catch (e) {
        continue;
      }
      const refreshed = await svc.entities.ImportJob.filter({ id: job.id }, undefined, 1, 0);
      if (!refreshed?.[0] || refreshed[0].status !== 'running' || refreshed[0].started_time !== claimTime) {
        continue;
      }

      try {
        // Re-fetch the admin to resolve school_id + has_branches server-side.
        const admin = await verifyAdmin(svc, job.admin_user_id);
        if (!admin) {
          throw new Error('Admin account not found or inactive');
        }

        const rows = (job.payload && job.payload.rows) || [];
        const executorArgs = [svc, admin.school_id, job.school_identifier || admin.school_identifier || '', admin, rows];

        let result;
        if (job.module === 'students') {
          result = await executeStudentBulkCreate(...executorArgs);
        } else if (job.module === 'staff') {
          result = await executeStaffBulkCreate(...executorArgs);
        } else if (job.module === 'parents') {
          result = await executeParentBulkCreate(...executorArgs);
        } else {
          throw new Error('Unknown module: ' + job.module);
        }

        await svc.entities.ImportJob.update(job.id, {
          status: 'completed',
          result,
          completed_time: new Date().toISOString(),
        });
        results.completed++;
      } catch (err) {
        await svc.entities.ImportJob.update(job.id, {
          status: 'failed',
          error_message: err?.message || 'Unknown error',
          completed_time: new Date().toISOString(),
        });
        results.failed++;
        results.errors.push({ job_id: job.id, error: err?.message || 'Unknown error' });
      }
      results.processed++;
    }

    return Response.json({ success: true, ...results });
  } catch (error) {
    return Response.json({ success: false, error: error.message }, { status: 500 });
  }
}