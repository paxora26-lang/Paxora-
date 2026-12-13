import { secrets } from "base44:runtime";

// ─────────────────────────────────────────────────────────────────────────
// Shared PostgREST helpers — used by agent-facing backend functions that
// read/write Supabase (the portal's primary data store) directly, without
// going through the Base44 entity API.  This keeps Supabase query-building
// logic in one place so the agent data function and any future agent-facing
// function stay consistent.
// ─────────────────────────────────────────────────────────────────────────

// Translate a MongoDB-style filter object to PostgREST query string params.
//   { field: value }                  →  field=eq.value
//   { field: { $in: [a, b] } }        →  field=in.("a","b")
//   { field: { $gte: 10 } }           →  field=gte.10
//   { field: { $lte: 10 } }           →  field=lte.10
//   { field: { $ne: 'x' } }           →  field=neq.x
//   { field: null }                   →  field=is.null
export function buildFilterParams(filter: Record<string, any>): string[] {
  const params: string[] = [];
  for (const [field, condition] of Object.entries(filter)) {
    if (condition === null || condition === undefined) {
      params.push(`${field}=is.null`);
    } else if (typeof condition === 'object' && !Array.isArray(condition)) {
      for (const [op, val] of Object.entries(condition)) {
        if (op === '$in' && Array.isArray(val)) {
          const vals = val.map(v =>
            typeof v === 'string' ? `"${v.replace(/"/g, '""')}"` : String(v)
          ).join(',');
          params.push(`${field}=in.(${vals})`);
        } else if (op === '$gte') {
          params.push(`${field}=gte.${encodeURIComponent(String(val))}`);
        } else if (op === '$lte') {
          params.push(`${field}=lte.${encodeURIComponent(String(val))}`);
        } else if (op === '$gt') {
          params.push(`${field}=gt.${encodeURIComponent(String(val))}`);
        } else if (op === '$lt') {
          params.push(`${field}=lt.${encodeURIComponent(String(val))}`);
        } else if (op === '$ne') {
          params.push(`${field}=neq.${encodeURIComponent(String(val))}`);
        } else if (op === '$exists') {
          params.push(val ? `${field}=not.is.null` : `${field}=is.null`);
        }
      }
    } else {
      params.push(`${field}=eq.${encodeURIComponent(String(condition))}`);
    }
  }
  return params;
}

// Translate Base44 sort to PostgREST order.
//   '-created_date'  →  'created_date.desc'
//   'name'           →  'name.asc'
export function translateSort(sort?: string): string | null {
  if (!sort) return null;
  if (sort.startsWith('-')) return `${sort.slice(1)}.desc`;
  return `${sort}.asc`;
}

function baseUrl(): string {
  return (secrets.get("SUPABASE_READ_REPLICA_URL") || secrets.get("SUPABASE_URL") || '').replace(/\/rest\/v1\/?$/, '');
}

function authHeaders(): Record<string, string> {
  const key = secrets.get("SUPABASE_SERVICE_ROLE_KEY") || '';
  return {
    apikey: key,
    Authorization: `Bearer ${key}`,
    "Content-Type": "application/json",
  };
}

// Read rows from a Supabase table with a MongoDB-style filter.  Parses
// JSONB fields that were stored as strings back to native objects.
export async function readTable(
  table: string,
  filter: Record<string, any>,
  sort?: string,
  limit?: number,
  skip?: number
): Promise<any[]> {
  const url = baseUrl();
  const key = secrets.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) throw new Error('Supabase not configured');

  const params = buildFilterParams(filter);
  const order = translateSort(sort);
  if (order) params.push(`order=${order}`);
  const lim = limit != null ? Number(limit) : 1000;
  const off = skip != null ? Number(skip) : 0;
  params.push(`limit=${lim}`);
  params.push(`offset=${off}`);

  const resp = await fetch(`${url}/rest/v1/${table}?select=*&${params.join('&')}`, {
    headers: authHeaders(),
  });
  if (!resp.ok) throw new Error(`read ${table}: ${resp.status}`);
  let data = await resp.json();

  if (Array.isArray(data)) {
    for (const record of data) {
      if (!record || typeof record !== 'object') continue;
      for (const k of Object.keys(record)) {
        const v = record[k];
        if (typeof v === 'string' && v.length > 1 && (v[0] === '{' || v[0] === '[')) {
          try { record[k] = JSON.parse(v); } catch { /* not JSON, keep original */ }
        }
      }
    }
  }
  return data;
}

// Patch a single row by id (service role bypasses RLS).  Strips id and
// school_id from the payload so tenant fields can never be overridden.
export async function patchRow(table: string, id: string, data: Record<string, any>): Promise<void> {
  const url = baseUrl();
  const key = secrets.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) throw new Error('Supabase not configured');
  const clean: Record<string, any> = { ...data };
  delete clean.id;
  delete clean.school_id;
  const resp = await fetch(`${url}/rest/v1/${table}?id=eq.${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { ...authHeaders(), Prefer: 'return=minimal' },
    body: JSON.stringify(clean),
  });
  if (!resp.ok) throw new Error(`patch ${table}: ${resp.status}`);
}

// Insert a single row (service role bypasses RLS).  Ignores duplicates.
export async function insertRow(table: string, data: Record<string, any>): Promise<void> {
  const url = baseUrl();
  const key = secrets.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) throw new Error('Supabase not configured');
  const resp = await fetch(`${url}/rest/v1/${table}`, {
    method: 'POST',
    headers: { ...authHeaders(), Prefer: 'return=minimal,resolution=ignore-duplicates' },
    body: JSON.stringify(data),
  });
  if (!resp.ok) throw new Error(`insert ${table}: ${resp.status}`);
}