// Pure helpers for the Cloudinary cleanup job (no network, unit tested).

export const PREFIX = 'algoroom/';
const OWNED = /^algoroom\/(listings|profiles)\/[A-Za-z0-9]+\/[A-Za-z0-9/_-]+$/;

/** Only ids inside the app's own folders may ever be deleted. */
export const isAppId = (id) => typeof id === 'string' && OWNED.test(id);

export function chunk(items, size) {
  const out = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/**
 * Picks uploaded files that no listing, profile or pending deletion refers to
 * and that are old enough not to belong to an upload still being saved.
 */
export function planSweep({ resources, referenced, now, minAgeHours = 24, max = 300 }) {
  const cutoff = now - minAgeHours * 3600 * 1000;
  const orphans = resources
    .filter((r) => isAppId(r.public_id))
    .filter((r) => !referenced.has(r.public_id))
    .filter((r) => Date.parse(r.created_at) < cutoff)
    .map((r) => r.public_id);
  return { orphans: orphans.slice(0, max), truncated: orphans.length > max };
}

/** Refuses to sweep when the reference list looks wrong (e.g. wrong project). */
export function sweepLooksSafe({ resources, referenced }) {
  return !(referenced.size === 0 && resources.length > 5);
}
