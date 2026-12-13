export const DEFAULT_SAFE_SELECT = {
  SchoolUser:
    'id,created_date,updated_date,created_by_id,school_id,auth_user_id,login_id,role,staff_role,full_name,account_status,plan,plan_start_date,plan_expires_at,auto_deactivated,has_branches,school_identifier,max_students,max_staff,max_parents,max_branches',
  PlatformAdmin:
    'id,created_date,updated_date,created_by_id,full_name,email,role,status,last_login,profile_photo,two_factor_enabled,auth_user_id',
};

export function toOrderParam(sort) {
  if (!sort) return null;
  if (sort.startsWith('-')) return `${sort.slice(1)}.desc`;
  return `${sort}.asc`;
}

export function buildFilterParams(filter) {
  if (!filter || typeof filter !== 'object') return [];
  const parts = [];
  for (const [key, value] of Object.entries(filter)) {
    if (value === undefined || value === null || value === '' || value === 'all') continue;
    if (typeof value === 'object' && !Array.isArray(value)) {
      if (value.$in && Array.isArray(value.$in)) {
        const validVals = value.$in.filter((v) => v !== 'all' && v !== null && v !== undefined && v !== '');
        if (validVals.length === 0) continue;
        const vals = validVals.map((v) => encodeURIComponent(String(v))).join(',');
        parts.push(`${key}=in.(${vals})`);
      } else if (value.$gte !== undefined) {
        parts.push(`${key}=gte.${encodeURIComponent(String(value.$gte))}`);
      } else if (value.$lte !== undefined) {
        parts.push(`${key}=lte.${encodeURIComponent(String(value.$lte))}`);
      } else if (value.$neq !== undefined) {
        parts.push(`${key}=neq.${encodeURIComponent(String(value.$neq))}`);
      }
      continue;
    }
    parts.push(`${key}=eq.${encodeURIComponent(String(value))}`);
  }
  return parts;
}

export function buildSelectParam(select, entityName) {
  const effectiveSelect = select || (entityName ? DEFAULT_SAFE_SELECT[entityName] : null);
  if (!effectiveSelect) return null;
  const fields = Array.isArray(effectiveSelect)
    ? effectiveSelect.map((f) => String(f).trim()).filter(Boolean).join(',')
    : String(effectiveSelect).trim();
  return fields ? `select=${fields}` : null;
}

export function buildSearchParam(search, searchFields) {
  const term = typeof search === 'string' ? search.trim() : '';
  if (!term || !Array.isArray(searchFields) || searchFields.length === 0) return null;
  const cleaned = term.replace(/[,()*]/g, ' ').trim();
  if (!cleaned) return null;
  const encoded = encodeURIComponent(cleaned);
  const clauses = searchFields
    .map((f) => String(f).trim())
    .filter(Boolean)
    .map((f) => `${f}.ilike.*${encoded}*`);
  if (clauses.length === 0) return null;
  return `or(${clauses.join(',')})`;
}

/**
 * Combines zero, one, or more PostgREST `or(...)` expressions without
 * overwriting the `or=` query parameter when both search and status ORs exist.
 * @param {Array<string | null | undefined>} orExprs - expressions like `or(a.eq.1,a.is.null)`
 * @returns {string | null}
 */
export function combineOrParams(orExprs) {
  const clean = (orExprs || [])
    .map((e) => (typeof e === 'string' ? e.trim() : ''))
    .filter(Boolean)
    .map((e) => (e.startsWith('or=') ? e.slice(3) : e));
  if (clean.length === 0) return null;
  if (clean.length === 1) return `or=${clean[0].startsWith('or(') ? clean[0].slice(2) : clean[0]}`;
  return `and=(${clean.map((e) => (e.startsWith('or(') ? e : `or${e}`)).join(',')})`;
}

export function parseContentRangeTotal(contentRange, fallback = 0) {
  if (!contentRange || typeof contentRange !== 'string') return fallback;
  const match = contentRange.match(/\/(\d+)$/);
  return match ? parseInt(match[1], 10) : fallback;
}

