import { supabaseRead, supabaseGet, supabasePaginate } from '@/lib/supabaseClientRead';
import {
  supabaseCreate, supabaseUpdate, supabaseDelete,
  supabaseBulkCreate, supabaseDeleteMany
} from '@/lib/supabaseClientWrite';
import { base44, rawBase44 } from '@/api/base44Client';
import { appParams } from '@/lib/app-params';

// ── Fire-and-forget Base44 backup ──────────────────────────────────────
function backupToBase44(entityName, operation, payload) {
  if (!appParams.appId) return;
  try {
    const entity = rawBase44.entities?.[entityName];
    if (!entity || typeof entity[operation] !== 'function') return;
    if (operation === 'create') entity.create(payload).catch(() => {});
    else if (operation === 'bulkCreate') entity.bulkCreate(payload).catch(() => {});
    else if (operation === 'update') entity.update(payload.id, payload.updates).catch(() => {});
    else if (operation === 'delete') entity.delete(payload).catch(() => {});
  } catch { /* ignore — backup is best-effort */ }
}

// ─────────────────────────────────────────────────────────────────────────
// SUPER ADMIN CLIENT — SUPABASE DIRECT (ZERO INTEGRATION CREDITS)
// ─────────────────────────────────────────────────────────────────────────

function getPlatformAdminSession() {
  try {
    const raw = localStorage.getItem('platform_admin_session');
    if (raw) {
      const session = JSON.parse(raw);
      if (session?.id) return session;
    }
  } catch { /* ignore */ }
  return null;
}

function requireAdmin() {
  const session = getPlatformAdminSession();
  if (!session) throw new Error('No active platform admin session');
  return session;
}

/** @type {import('@/types/base44').SuperAdminClient} */
export const superAdmin = {
  entities: /** @type {import('@/types/base44').SuperAdminClient['entities']} */ (new Proxy({}, {
    get(_target, entityName) {
      const name = String(entityName);
      return {
        list: async (sort, limit, select) => {
          requireAdmin();
          return await supabaseRead(name, { sort, limit, skip: 0, select });
        },
        filter: async (query, sort, limit, skip, select) => {
          requireAdmin();
          return await supabaseRead(name, { filter: query, sort, limit, skip, select });
        },
        listPaginated: async (opts) => {
          requireAdmin();
          const { filter, orFilters, sort, page, per_page, perPage, search, search_fields, searchFields, select } = opts || {};
          return await supabasePaginate(name, {
            filter,
            orFilters,
            sort,
            page: page || 1,
            perPage: perPage || per_page || 50,
            search,
            searchFields: searchFields || search_fields,
            select,
          });
        },
        get: async (id) => {
          requireAdmin();
          return await supabaseGet(entityName, id);
        },
        create: async (data) => {
          const session = requireAdmin();
          const record = await supabaseCreate(entityName, data, session);
          backupToBase44(entityName, 'create', data);
          return record;
        },
        update: async (id, data) => {
          requireAdmin();
          const { school_id, branch_id, ...clean } = data || {};
          const record = await supabaseUpdate(entityName, id, clean);
          backupToBase44(entityName, 'update', { id, updates: clean });
          return record;
        },
        delete: async (id) => {
          requireAdmin();
          await supabaseDelete(entityName, id);
          backupToBase44(entityName, 'delete', id);
          return { id };
        },
        deleteMany: async (query) => {
          requireAdmin();
          return await supabaseDeleteMany(entityName, query);
        },
        bulkCreate: async (data) => {
          const session = requireAdmin();
          const created = await supabaseBulkCreate(entityName, data, session);
          backupToBase44(entityName, 'bulkCreate', data);
          return created;
        },
      };
    },
  })),
  // UploadFile and other integrations pass through the school-scoped
  // proxy — they use the app token and don't need PlatformAdmin verification.
  integrations: base44.integrations,
};