import test from 'node:test';
import assert from 'node:assert/strict';
import { hasAppMetadataChanged, type SchoolAppMetadata } from './authHelpers.ts';
import { toOrderParam, buildFilterParams, buildSelectParam } from '../src/lib/supabaseQueryHelpers.js';

const baseMeta: SchoolAppMetadata = {
  school_id: 'school-123',
  role: 'admin',
  staff_role: null,
  branch_id: null,
  school_user_id: 'user-1',
  full_name: 'Jane Doe',
  has_branches: false,
};

test('hasAppMetadataChanged returns false when claims match', () => {
  assert.equal(hasAppMetadataChanged({ ...baseMeta }, baseMeta), false);
});

test('hasAppMetadataChanged treats missing optional fields as null/false consistently', () => {
  assert.equal(
    hasAppMetadataChanged(
      {
        school_id: 'school-123',
        role: 'admin',
        school_user_id: 'user-1',
        full_name: 'Jane Doe',
      },
      baseMeta
    ),
    false
  );
});

test('hasAppMetadataChanged returns true when existing metadata is null or any claim differs', () => {
  assert.equal(hasAppMetadataChanged(null, baseMeta), true);
  assert.equal(hasAppMetadataChanged({ ...baseMeta, role: 'staff' }, baseMeta), true);
  assert.equal(hasAppMetadataChanged({ ...baseMeta, branch_id: 'branch-1' }, baseMeta), true);
  assert.equal(hasAppMetadataChanged({ ...baseMeta, has_branches: true }, baseMeta), true);
});

test('toOrderParam formats asc and desc sorts', () => {
  assert.equal(toOrderParam('-created_date'), 'created_date.desc');
  assert.equal(toOrderParam('full_name'), 'full_name.asc');
  assert.equal(toOrderParam(undefined), null);
});

test('buildSelectParam formats string and array projections', () => {
  assert.equal(buildSelectParam('id,full_name'), 'select=id,full_name');
  assert.equal(buildSelectParam(['id', ' email ', '']), 'select=id,email');
  assert.equal(buildSelectParam(null), null);
});

test('buildFilterParams handles equality and $in filters cleanly', () => {
  const params = buildFilterParams({
    school_id: 'sch-1',
    id: { $in: ['a', 'b'] },
    ignored: null,
  });
  assert.deepEqual(params, ['school_id=eq.sch-1', 'id=in.(a,b)']);
});
