// Paginate through ALL records of an entity, beyond the platform's
// per-request cap (5,000). Used for large datasets like students/parents
// where we need to support 10,000+ records.
//
// Usage:
//   listAll(base44.entities.Student)
//   listAll(base44.entities.Student, '-created_date')
//   filterAll(base44.entities.Attendance, { date: '2026-07-15' })
export async function listAll(entity, sort, batchSize = 1000) {
  let skip = 0;
  let all = [];
  while (true) {
    const page = await entity.list(sort, batchSize, skip);
    all = all.concat(page);
    if (!page.length || page.length < batchSize) break;
    skip += batchSize;
  }
  return all;
}

export async function filterAll(entity, query, sort, batchSize = 1000) {
  let skip = 0;
  let all = [];
  while (true) {
    const page = await entity.filter(query, sort, batchSize, skip);
    all = all.concat(page);
    if (!page.length || page.length < batchSize) break;
    skip += batchSize;
  }
  return all;
}