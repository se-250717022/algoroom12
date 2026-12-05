// Scheduled cleanup of Cloudinary files that AlgoRoom no longer uses.
// Runs in GitHub Actions with the API secret; the app itself never has it.
import { initializeApp, cert } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { PREFIX, chunk, isAppId, planSweep, sweepLooksSafe } from './plan.mjs';

const { CLOUDINARY_CLOUD_NAME: cloud, CLOUDINARY_API_KEY: key, CLOUDINARY_API_SECRET: secret } =
  process.env;
const dryRun = process.env.DRY_RUN === 'true';
if (!cloud || !key || !secret || !process.env.FIREBASE_SERVICE_ACCOUNT) {
  throw new Error('Missing CLOUDINARY_* or FIREBASE_SERVICE_ACCOUNT settings');
}

initializeApp({ credential: cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT)) });
const db = getFirestore();
const auth = 'Basic ' + Buffer.from(`${key}:${secret}`).toString('base64');
const base = `https://api.cloudinary.com/v1_1/${encodeURIComponent(cloud)}`;

async function cloudinary(method, path, params = []) {
  const url = new URL(base + path);
  for (const [name, value] of params) url.searchParams.append(name, value);
  const response = await fetch(url, { method, headers: { Authorization: auth } });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(`${method} ${path} failed: ${response.status} ${body.error?.message ?? ''}`);
  }
  return body;
}

/** Deletes public ids; returns the ids that are gone (deleted or not found). */
async function destroy(ids) {
  const gone = new Set();
  for (const part of chunk(ids.filter(isAppId), 100)) {
    if (dryRun) {
      console.log('[dry run] would delete', part);
      continue;
    }
    const result = await cloudinary(
      'DELETE',
      '/resources/image/upload',
      part.map((id) => ['public_ids[]', id]).concat([['invalidate', 'true']]),
    );
    for (const [id, state] of Object.entries(result.deleted ?? {})) {
      if (state === 'deleted' || state === 'not_found') gone.add(id);
    }
  }
  return gone;
}

// 1. Files the app queued after a replace, removal or listing deletion.
const queue = await db.collection('photoDeletions').limit(500).get();
const queued = queue.docs.map((doc) => ({ ref: doc.ref, id: doc.get('publicId') }));
const done = await destroy(queued.map((q) => q.id));
if (!dryRun) {
  await Promise.all(queued.filter((q) => done.has(q.id) || !isAppId(q.id)).map((q) => q.ref.delete()));
}
console.log(`Queue: ${queued.length} entries, ${done.size} files removed`);

// 2. Listings that were left in "deleting" (app closed mid-delete).
const stuck = await db.collection('listings').where('status', '==', 'deleting').get();
for (const doc of stuck.docs) {
  const ids = [...(doc.get('imagePaths') ?? []), ...(doc.get('retiredPaths') ?? [])];
  const removed = await destroy(ids);
  if (!dryRun && ids.every((id) => removed.has(id))) await doc.ref.delete();
}
console.log(`Stuck deleting listings: ${stuck.size}`);

// 3. Uploads that were never linked to a listing or profile (abandoned saves).
const referenced = new Set();
for (const doc of (await db.collection('listings').select('imagePaths', 'retiredPaths').get()).docs) {
  for (const id of [...(doc.get('imagePaths') ?? []), ...(doc.get('retiredPaths') ?? [])]) referenced.add(id);
}
for (const doc of (await db.collection('profiles').select('photoPublicId').get()).docs) {
  if (doc.get('photoPublicId')) referenced.add(doc.get('photoPublicId'));
}
for (const doc of (await db.collection('photoDeletions').select('publicId').get()).docs) {
  referenced.add(doc.get('publicId'));
}
const resources = [];
let cursor;
do {
  const page = await cloudinary('GET', '/resources/image/upload', [
    ['prefix', PREFIX],
    ['max_results', '500'],
    ...(cursor ? [['next_cursor', cursor]] : []),
  ]);
  resources.push(...page.resources);
  cursor = page.next_cursor;
} while (cursor);

if (!sweepLooksSafe({ resources, referenced })) {
  console.warn('Skipping sweep: no references found but many files exist. Check the Firebase project.');
} else {
  const { orphans, truncated } = planSweep({ resources, referenced, now: Date.now() });
  const removed = await destroy(orphans);
  console.log(`Sweep: ${orphans.length} unused files${truncated ? ' (more remain)' : ''}, ${removed.size} removed`);
}
