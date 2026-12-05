import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chunk, isAppId, planSweep, sweepLooksSafe } from './plan.mjs';

const now = Date.parse('2026-12-06T12:00:00Z');
const old = '2026-12-04T12:00:00Z';
const fresh = '2026-12-06T11:00:00Z';

test('only the app folders count as deletable ids', () => {
  assert.ok(isAppId('algoroom/listings/uid1/list1/rev1-0'));
  assert.ok(isAppId('algoroom/profiles/uid1/abc123'));
  assert.ok(!isAppId('other/folder/file'));
  assert.ok(!isAppId('algoroom/../secret'));
  assert.ok(!isAppId(undefined));
});

test('sweep keeps referenced and recent files', () => {
  const resources = [
    { public_id: 'algoroom/listings/u/l/a-0', created_at: old },
    { public_id: 'algoroom/listings/u/l/b-0', created_at: old },
    { public_id: 'algoroom/listings/u/l/c-0', created_at: fresh },
    { public_id: 'unrelated/file', created_at: old },
  ];
  const referenced = new Set(['algoroom/listings/u/l/a-0']);
  const { orphans } = planSweep({ resources, referenced, now });
  assert.deepEqual(orphans, ['algoroom/listings/u/l/b-0']);
});

test('sweep limits a run and flags the rest', () => {
  const resources = Array.from({ length: 5 }, (_, i) => ({ public_id: `algoroom/profiles/u/p${i}`, created_at: old }));
  const result = planSweep({ resources, referenced: new Set(['x']), now, max: 2 });
  assert.equal(result.orphans.length, 2);
  assert.ok(result.truncated);
});

test('sweep refuses to run without any references', () => {
  const resources = Array.from({ length: 10 }, (_, i) => ({ public_id: `algoroom/profiles/u/p${i}`, created_at: old }));
  assert.ok(!sweepLooksSafe({ resources, referenced: new Set() }));
  assert.ok(sweepLooksSafe({ resources, referenced: new Set(['a']) }));
});

test('chunk splits into batches', () => {
  assert.deepEqual(chunk([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]]);
});
