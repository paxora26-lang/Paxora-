// ─────────────────────────────────────────────────────────────────────────
// PAGINATED EXPORT UTILITY
//
// Fetches all records from an entity in batches to avoid loading the entire
// dataset into memory at once.  Prevents browser crashes and API timeouts
// on schools with 100,000+ records.
//
// The data proxy auto-injects school_id (and branch_id for branch-scoped
// entities) into every filter call, so pagination is always tenant-scoped.
//
// Usage:
//   import { fetchAllPaginated } from '@/lib/paginatedExport';
//   const records = await fetchAllPaginated(
//     base44.entities.Student,
//     { class_id: 'abc' },        // optional filter
//     '-created_date',              // sort field
//     500,                          // batch size
//     (count) => setProgress(count) // progress callback
//   );
// ─────────────────────────────────────────────────────────────────────────

const DEFAULT_BATCH_SIZE = 500;

/**
 * Fetches all records from an entity in paginated batches.
 *
 * @param {object} entity - A base44 entity (e.g. base44.entities.Student)
 * @param {object} [filterObj={}] - Filter conditions (school_id is auto-injected by the proxy)
 * @param {string} [sortField='-created_date'] - Sort field for consistent pagination
 * @param {number} [batchSize=500] - Number of records per batch (500–1000 recommended)
 * @param {function} [onProgress] - Optional callback receiving the running count
 * @returns {Promise<Array>} All matching records
 */
export async function fetchAllPaginated(
  entity,
  filterObj = {},
  sortField = '-created_date',
  batchSize = DEFAULT_BATCH_SIZE,
  onProgress = null
) {
  let all = [];
  let skip = 0;
  let hasMore = true;

  while (hasMore) {
    const batch = await entity.filter(filterObj, sortField, batchSize, skip);
    if (!batch || batch.length === 0) {
      hasMore = false;
      break;
    }
    all = all.concat(batch);
    if (typeof onProgress === 'function') {
      onProgress(all.length);
    }
    if (batch.length < batchSize) {
      hasMore = false;
    } else {
      skip += batchSize;
    }
  }

  return all;
}