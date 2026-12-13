import { createClient } from '@base44/sdk';
import { appParams } from '@/lib/app-params';
import { syncToSupabaseClient } from '@/lib/supabaseClientSync';
import { supabaseRead, supabaseGet, supabasePaginate, ENTITY_TABLE_MAP } from '@/lib/supabaseClientRead';
import {
  supabaseCreate, supabaseUpdate, supabaseDelete,
  supabaseBulkCreate, supabaseUpdateMany, supabaseDeleteMany, supabaseBulkUpdate
} from '@/lib/supabaseClientWrite';

const { appId, token, functionsVersion, appBaseUrl } = appParams;

function createStandaloneClient() {
  const noopAsync = async () => null;
  const createEntityStub = () => ({
    list: noopAsync,
    filter: noopAsync,
    listPaginated: async () => ({ records: [], total: 0, page: 1, perPage: 25, totalPages: 1 }),
    get: noopAsync,
    create: noopAsync,
    bulkCreate: noopAsync,
    update: noopAsync,
    updateMany: noopAsync,
    bulkUpdate: noopAsync,
    delete: noopAsync,
    deleteMany: noopAsync,
    subscribe: () => () => {},
  });
  const baseEntities = {};
  for (const name of Object.keys(ENTITY_TABLE_MAP)) {
    baseEntities[name] = createEntityStub();
  }
  const entities = /** @type {import('@/types/base44').Base44Client['entities']} */ (new Proxy(baseEntities, {
    get(target, prop) {
      if (typeof prop !== 'string') return undefined;
      if (!target[prop]) target[prop] = createEntityStub();
      return target[prop];
    },
  }));
  return {
    entities,
    auth: {
      me: async () => null,
      isAuthenticated: async () => false,
      updateMe: async () => null,
      logout: () => {},
      redirectToLogin: () => {},
    },
    functions: {
      invoke: async () => { throw new Error('Backend function requires Base44 runtime'); },
    },
    integrations: {
      Core: {
        SendEmail: async () => { throw new Error('Email integration requires Base44 runtime'); },
        UploadFile: async () => { throw new Error('File upload integration requires Base44 runtime'); },
        UploadPublicFile: async () => { throw new Error('Public file upload integration requires Base44 runtime'); },
        InvokeLLM: async () => { throw new Error('AI integration requires Base44 runtime'); },
      },
    },
    connectors: {
      connectAppUser: async () => null,
      disconnectAppUser: async () => null,
    },
    analytics: {
      track: () => {},
      cleanup: () => {},
    },
  };
}

// Raw client — no school-scope injection. Used by the SuperAdmin portal
// and any code that needs cross-school access (e.g. platform-level queries).
// Only instantiate the Base44 SDK client when a real appId is configured;
// otherwise use the standalone Supabase stub to prevent /api/apps/null/ 404 calls.
/** @type {import('@/types/base44').Base44Client} */
export const rawBase44 = appId
  ? /** @type {import('@/types/base44').Base44Client} */ (/** @type {unknown} */ (createClient({
      appId,
      token,
      functionsVersion,
      serverUrl: '',
      requiresAuth: false,
      appBaseUrl
    })))
  : createStandaloneClient();

// ── Supabase per-write sync: DIRECT CLIENT-SIDE (zero credits) ────────
// After every create/update/delete, the change is mirrored directly to
// Supabase via the PostgREST REST API from the browser. No backend
// function call, no integration credits. Fire-and-forget: if the sync
// fails, Base44 remains the source of truth and the supabaseBackfill
// function reconciles periodically.
function syncToSupabase(entityName, operation, data) {
  return syncToSupabaseClient(entityName, operation, data);
}

// ── Multi-tenant school-scope + branch-scope layer ─────────────────────
//
// When a school user is logged in, their session is stored in localStorage
// (key: "school_auth_user") containing school_id, branch_id, role, etc.
//
// Every entity operation made through the default `base44` export
// automatically injects school_id so schools can never see each other's
// data.  RLS rules on the Base44 entities enforce this server-side
// (user.data.school_id is stamped via base44.auth.updateMe() at login).
//
// All CRUD goes directly through the Base44 entity API (NOT backend
// functions), so the app works even when integration credits are exhausted.
// Supabase sync is fire-and-forget — it runs when credits are available
// and silently skips when they're not.

import { NON_SCHOOL_SCOPED_ENTITIES, BRANCH_SCOPED_ENTITIES } from '@/lib/entityConstants';

function getCurrentSession() {
  try {
    const stored = localStorage.getItem('school_auth_user');
    if (!stored) return null;
    return JSON.parse(stored);
  } catch {
    return null;
  }
}

// Wrap a single entity so school_id (and branch_id for branch-scoped
// entities) is injected into every collection-level operation.
const hasBase44Backend = Boolean(appId);

function wrapEntityWithSchoolScope(entity, entityName) {
  return new Proxy(entity, {
    get(target, prop) {
      const original = target[prop];
      if (typeof original !== 'function') return original;

      const session = getCurrentSession();
      const schoolId = session?.school_id || null;
      const branchId = session?.branch_id || null;

      // No active school session, or entity is not school-scoped —
      // use Supabase directly for both reads and writes, and only hit Base44 when appId exists.
      if (!schoolId || NON_SCHOOL_SCOPED_ENTITIES.has(entityName)) {
        return (...args) => {
          if (prop === 'list') {
            return (async () => {
              try {
                const result = await supabaseRead(entityName, {
                  sort: args[0], limit: args[1], skip: args[2],
                });
                if (!hasBase44Backend || (result && result.length > 0)) return result;
                return await original.apply(target, args);
              } catch (err) {
                if (!hasBase44Backend) throw err;
                return await original.apply(target, args);
              }
            })();
          }
          if (prop === 'filter') {
            return (async () => {
              try {
                const result = await supabaseRead(entityName, {
                  filter: args[0] || {}, sort: args[1], limit: args[2], skip: args[3], select: args[4],
                });
                if (!hasBase44Backend || (result && result.length > 0)) return result;
                return await original.apply(target, args);
              } catch (err) {
                if (!hasBase44Backend) throw err;
                return await original.apply(target, args);
              }
            })();
          }
          if (prop === 'listPaginated') {
            return (async () => {
              const opts = args[0] || {};
              return await supabasePaginate(entityName, {
                filter: opts.filter || {},
                orFilters: opts.orFilters,
                sort: opts.sort,
                page: opts.page ?? 1,
                perPage: opts.perPage ?? opts.per_page ?? 25,
                search: opts.search,
                searchFields: opts.searchFields ?? opts.search_fields,
                select: opts.select,
              });
            })();
          }
          if (prop === 'get') {
            return (async () => {
              try {
                const record = await supabaseGet(entityName, args[0]);
                if (record || !hasBase44Backend) return record;
                return await original.apply(target, args);
              } catch (err) {
                if (!hasBase44Backend) throw err;
                return await original.apply(target, args);
              }
            })();
          }
          if (prop === 'create') {
            return (async () => {
              try {
                const s = getCurrentSession();
                const record = await supabaseCreate(entityName, args[0], s);
                if (hasBase44Backend) original.apply(target, args).catch(() => {});
                return record;
              } catch (err) {
                if (!hasBase44Backend) throw err;
                return await original.apply(target, args);
              }
            })();
          }
          if (prop === 'bulkCreate') {
            return (async () => {
              try {
                const s = getCurrentSession();
                const created = await supabaseBulkCreate(entityName, args[0], s);
                if (hasBase44Backend) original.apply(target, args).catch(() => {});
                return created;
              } catch (err) {
                if (!hasBase44Backend) throw err;
                return await original.apply(target, args);
              }
            })();
          }
          if (prop === 'update') {
            return (async () => {
              try {
                const { school_id, branch_id, ...clean } = args[1] || {};
                const record = await supabaseUpdate(entityName, args[0], clean);
                if (hasBase44Backend) original.apply(target, args).catch(() => {});
                return record;
              } catch (err) {
                if (!hasBase44Backend) throw err;
                return await original.apply(target, args);
              }
            })();
          }
          if (prop === 'delete') {
            return (async () => {
              try {
                await supabaseDelete(entityName, args[0]);
                if (hasBase44Backend) original.apply(target, args).catch(() => {});
                return { id: args[0] };
              } catch (err) {
                if (!hasBase44Backend) throw err;
                return await original.apply(target, args);
              }
            })();
          }
          if (prop === 'deleteMany') {
            return (async () => {
              try {
                await supabaseDeleteMany(entityName, args[0]);
                if (hasBase44Backend) original.apply(target, args).catch(() => {});
                return { success: true };
              } catch (err) {
                if (!hasBase44Backend) throw err;
                return await original.apply(target, args);
              }
            })();
          }
          if (prop === 'updateMany') {
            return (async () => {
              try {
                const setValues = args[1]?.$set || args[1] || {};
                const { school_id, branch_id, ...cleanSet } = setValues;
                await supabaseUpdateMany(entityName, args[0], cleanSet);
                if (hasBase44Backend) original.apply(target, args).catch(() => {});
                return { success: true };
              } catch (err) {
                if (!hasBase44Backend) throw err;
                return await original.apply(target, args);
              }
            })();
          }
          if (prop === 'bulkUpdate') {
            return (async () => {
              try {
                const result = await supabaseBulkUpdate(entityName, args[0]);
                if (hasBase44Backend) original.apply(target, args).catch(() => {});
                return result;
              } catch (err) {
                if (!hasBase44Backend) throw err;
                return await original.apply(target, args);
              }
            })();
          }
          if (!hasBase44Backend) return Promise.resolve([]);
          return original.apply(target, args);
        };
      }

      const isBranchScoped = BRANCH_SCOPED_ENTITIES.has(entityName);
      const isSchoolAdmin = session?.role === 'admin' || (session?.role === 'staff' && session?.staff_role === 'vice_admin');
      // For school admins and vice-admins, do NOT automatically inject branch_id into collection queries,
      // because admins manage the entire school across all branches.
      // Only inject branch_id for branch-restricted users (staff/students) when no explicit branch was filtered.
      const shouldInjectBranch = !isSchoolAdmin && isBranchScoped && !!branchId;

      const scopedFilter = (extra = {}) => {
        const filter = { ...extra, school_id: schoolId };
        // If extra explicitly requested all branches or empty string, remove branch_id
        if (filter.branch_id === 'all' || filter.branch_id === '') {
          delete filter.branch_id;
        } else if (!filter.branch_id && shouldInjectBranch) {
          filter.branch_id = branchId;
        }
        return filter;
      };

      return (...args) => {
        switch (prop) {
          case 'list':
            return (async () => {
              try {
                const filter = scopedFilter();
                const result = await supabaseRead(entityName, {
                  filter, sort: args[0], limit: args[1], skip: args[2], schoolId,
                });
                if (!hasBase44Backend || (result && result.length > 0)) return result;
                return await target.filter(filter, args[0], args[1], args[2]);
              } catch (err) {
                if (!hasBase44Backend) throw err;
                return await target.filter(scopedFilter(), args[0], args[1], args[2]);
              }
            })();
          case 'filter':
            return (async () => {
              try {
                const filter = scopedFilter(args[0] || {});
                const result = await supabaseRead(entityName, {
                  filter, sort: args[1], limit: args[2], skip: args[3], schoolId, select: args[4],
                });
                if (!hasBase44Backend || (result && result.length > 0)) return result;
                return await target.filter(filter, args[1], args[2], args[3]);
              } catch (err) {
                if (!hasBase44Backend) throw err;
                return await target.filter(scopedFilter(args[0] || {}), args[1], args[2], args[3]);
              }
            })();
          case 'listPaginated':
            return (async () => {
              const opts = args[0] || {};
              const filter = scopedFilter(opts.filter || {});
              return await supabasePaginate(entityName, {
                filter,
                orFilters: opts.orFilters,
                sort: opts.sort,
                page: opts.page ?? 1,
                perPage: opts.perPage ?? opts.per_page ?? 25,
                search: opts.search,
                searchFields: opts.searchFields ?? opts.search_fields,
                schoolId,
                select: opts.select,
              });
            })();
          case 'create': {
            const data = { ...args[0], school_id: schoolId };
            if (shouldInjectBranch && !data.branch_id) data.branch_id = branchId;
            return (async () => {
              try {
                const s = getCurrentSession();
                const record = await supabaseCreate(entityName, data, s);
                if (hasBase44Backend) target.create(data).catch(() => {});
                return record;
              } catch (err) {
                if (!hasBase44Backend) throw err;
                return await target.create(data);
              }
            })();
          }
          case 'bulkCreate': {
            const records = (args[0] || []).map(r => ({
              ...r,
              school_id: schoolId,
              ...(shouldInjectBranch && !r.branch_id ? { branch_id: branchId } : {}),
            }));
            return (async () => {
              try {
                const s = getCurrentSession();
                const created = await supabaseBulkCreate(entityName, records, s);
                if (hasBase44Backend) target.bulkCreate(records).catch(() => {});
                return created;
              } catch (err) {
                if (!hasBase44Backend) throw err;
                return await target.bulkCreate(records);
              }
            })();
          }
          case 'update': {
            const updateId = args[0];
            if (!updateId) return hasBase44Backend ? original.apply(target, args) : Promise.reject(new Error('Update requires an id'));
            const { school_id, ...restUpdates } = args[1] || {};
            const cleanUpdates = !isSchoolAdmin && shouldInjectBranch
              ? (() => { const { branch_id, ...rest } = restUpdates; return rest; })()
              : restUpdates;
            return (async () => {
              try {
                const record = await supabaseUpdate(entityName, updateId, cleanUpdates);
                if (hasBase44Backend) target.update(updateId, cleanUpdates).catch(() => {});
                return record;
              } catch (err) {
                if (!hasBase44Backend) throw err;
                return await target.update(updateId, cleanUpdates);
              }
            })();
          }
          case 'updateMany': {
            const filter = scopedFilter(args[0] || {});
            const setValues = args[1]?.$set || args[1] || {};
            const { school_id, ...restSet } = setValues;
            const cleanSet = !isSchoolAdmin && shouldInjectBranch
              ? (() => { const { branch_id, ...rest } = restSet; return rest; })()
              : restSet;
            return (async () => {
              try {
                await supabaseUpdateMany(entityName, filter, cleanSet);
                if (hasBase44Backend) target.updateMany(filter, { $set: cleanSet }).catch(() => {});
                return { success: true };
              } catch (err) {
                if (!hasBase44Backend) throw err;
                return await target.updateMany(filter, { $set: cleanSet });
              }
            })();
          }
          case 'bulkUpdate': {
            const items = (args[0] || []).map(r => {
              const { school_id, ...rest } = r;
              const clean = !isSchoolAdmin && shouldInjectBranch
                ? (() => { const { branch_id, ...rest2 } = rest; return rest2; })()
                : rest;
              return { ...clean, school_id: schoolId };
            });
            return (async () => {
              try {
                const result = await supabaseBulkUpdate(entityName, items);
                if (hasBase44Backend) target.bulkUpdate(items).catch(() => {});
                return result;
              } catch (err) {
                if (!hasBase44Backend) throw err;
                return await target.bulkUpdate(items);
              }
            })();
          }
          case 'delete': {
            const deleteId = args[0];
            if (!deleteId) return hasBase44Backend ? original.apply(target, args) : Promise.reject(new Error('Delete requires an id'));
            return (async () => {
              try {
                await supabaseDelete(entityName, deleteId);
                if (hasBase44Backend) target.delete(deleteId).catch(() => {});
                return { id: deleteId };
              } catch (err) {
                if (!hasBase44Backend) throw err;
                return await target.delete(deleteId);
              }
            })();
          }
          case 'deleteMany': {
            const filter = scopedFilter(args[0] || {});
            return (async () => {
              try {
                await supabaseDeleteMany(entityName, filter);
                if (hasBase44Backend) target.deleteMany(filter).catch(() => {});
                return { success: true };
              } catch (err) {
                if (!hasBase44Backend) throw err;
                return await target.deleteMany(filter);
              }
            })();
          }
          case 'get': {
            const getId = args[0];
            if (!getId) return hasBase44Backend ? original.apply(target, args) : Promise.reject(new Error('Get requires an id'));
            return (async () => {
              try {
                const record = await supabaseGet(entityName, getId, schoolId);
                if (record) return record;
              } catch { /* fall through */ }
              if (hasBase44Backend) {
                const records = await target.filter({ id: getId, school_id: schoolId }, undefined, 1, 0);
                if (records && records.length > 0) return records[0];
              }
              throw new Error('Record not found or does not belong to your school');
            })();
          }
          case 'subscribe': {
            if (!hasBase44Backend) return () => {};
            const subCallback = args[0];
            if (typeof subCallback !== 'function') return original.apply(target, args);
            const filteredCallback = (event) => {
              const eventData = event?.data || {};
              if (eventData.school_id && eventData.school_id !== schoolId) return;
              if (injectBranch && eventData.branch_id && eventData.branch_id !== branchId) return;
              return subCallback(event);
            };
            return original.call(target, filteredCallback);
          }
          default:
            return hasBase44Backend ? original.apply(target, args) : Promise.resolve(null);
        }
      };
    },
  });
}

// The default export — every entity access is transparently school-scoped.
/** @type {import('@/types/base44').Base44Client} */
export const base44 = new Proxy(rawBase44, {
  get(target, prop) {
    if (prop === 'entities' && target.entities) {
      return new Proxy(target.entities, {
        get(entitiesTarget, entityName) {
          const entity = entitiesTarget[entityName];
          if (!entity || typeof entity !== 'object') return entity;
          return wrapEntityWithSchoolScope(entity, entityName);
        },
      });
    }
    // integrations, auth, users, analytics — pass through untouched
    return target[prop];
  },
});