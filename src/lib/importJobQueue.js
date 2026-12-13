// ─────────────────────────────────────────────────────────────────────────
// IMPORT JOB QUEUE CLIENT
//
// Frontend utilities for the background bulk-import job queue.  Used by
// StudentCsvImport, StaffCsvImport, and ParentCsvImport to enqueue large
// CSV imports as background jobs (processed by the importProcessor worker)
// instead of waiting synchronously — so 100+ schools importing 1000+ rows
// at the same time won't time out.
//
// Flow:
//   1. enqueueImport() — chunks rows into 250-row batches, creates an
//      ImportJob per chunk via the data function's 'enqueue' action, and
//      triggers the importProcessor worker to start processing immediately.
//   2. pollImportJobs() — checks the status of all job IDs (called every
//      3s by the component until all jobs are completed/failed).
//   3. aggregateJobResults() — merges per-job results into a single report.
// ─────────────────────────────────────────────────────────────────────────

import { base44 } from '@/api/base44Client';
import { appParams } from '@/lib/app-params';

const CHUNK_SIZE = 250;

/**
 * Enqueue a batch of rows as one or more background ImportJobs.
 * Rows are chunked at 250 per job to keep the payload field small.
 * Returns an array of job IDs.
 */
export async function enqueueImport(functionName, adminUserId, rows) {
  if (!appParams.appId) {
    throw new Error('Background import queue requires server worker');
  }
  const chunks = [];
  for (let i = 0; i < rows.length; i += CHUNK_SIZE) {
    chunks.push(rows.slice(i, i + CHUNK_SIZE));
  }

  const jobIds = [];
  for (const chunk of chunks) {
    const r = await base44.functions.invoke(functionName, {
      action: 'enqueue',
      admin_user_id: adminUserId,
      rows: chunk,
    });
    const d = r?.data || {};
    if (d.error) throw new Error(d.error);
    if (!d.job_id) throw new Error('Enqueue failed: no job_id returned');
    jobIds.push(d.job_id);
  }

  // Trigger the processor immediately so processing starts now
  // instead of waiting for the next scheduler tick.
  try {
    await base44.functions.invoke('importProcessor', {});
  } catch (e) {
    // Scheduler will catch up — non-critical.
  }

  return jobIds;
}

/**
 * Poll the status of all job IDs.  Returns { allDone, jobs }.
 * Also re-triggers the processor if any jobs are still pending,
 * so processing continues without waiting for the scheduler.
 */
export async function pollImportJobs(functionName, adminUserId, jobIds) {
  if (!appParams.appId) {
    throw new Error('Background import queue requires server worker');
  }
  const jobs = [];
  let allDone = true;
  let anyPending = false;

  for (const id of jobIds) {
    const r = await base44.functions.invoke(functionName, {
      action: 'job_status',
      admin_user_id: adminUserId,
      job_id: id,
    });
    const d = r?.data || {};
    if (d.error) throw new Error(d.error);
    jobs.push(d.job);
    if (d.job.status !== 'completed' && d.job.status !== 'failed') {
      allDone = false;
      anyPending = true;
    }
  }

  // Keep the processor running while jobs are pending.
  if (anyPending) {
    try {
      await base44.functions.invoke('importProcessor', {});
    } catch (e) { /* non-critical */ }
  }

  return { allDone, jobs };
}

/**
 * Merge per-job results into a single report object compatible with
 * the ImportReport component.
 */
export function aggregateJobResults(jobs, totalRows) {
  let success = 0, failed = 0, duplicateRows = 0;
  const failedRows = [];
  for (const job of jobs) {
    const r = job.result || {};
    success += r.success || 0;
    failed += r.failed || 0;
    duplicateRows += r.duplicateRows || 0;
    if (Array.isArray(r.failedRows)) failedRows.push(...r.failedRows);
  }
  return { success, failed, duplicateRows, failedRows, totalRows };
}