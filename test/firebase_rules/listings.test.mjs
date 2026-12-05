import { after, before, test } from 'node:test';
import { readFileSync } from 'node:fs';
import { assertFails, assertSucceeds, initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { deleteDoc, doc, getDoc, serverTimestamp, setDoc, updateDoc, writeBatch, Timestamp } from 'firebase/firestore';

let env;
const owner = 'seller';
const buyer = 'buyer';
const listing = (context, id) => doc(context.firestore(), 'listings', id);
const fresh = (id) => ({
  id, userId: owner, ownerName: 'Seller', title: 'Test listing',
  description: 'Test listing description', listingType: 'room',
  city: 'Muğla', district: 'Menteşe', cityKey: 'muğla', districtKey: 'menteşe',
  neighborhood: 'Kötekli', monthlyRent: 8000, deposit: null, buildingFee: null,
  houseType: '2+1', currentOccupants: 1, desiredRoommates: 1,
  availableDate: Timestamp.fromDate(new Date('2027-01-01T00:00:00Z')),
  furnished: true, smokingAllowed: false, petsAllowed: false,
  amenities: { wifi: true, balcony: false, heating: 'gas' },
  imagePaths: [], imageUrls: [], coverImageUrl: null, retiredPaths: [],
  createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
  status: 'draft', revision: 0, viewCount: 0,
});
const activate = (target) => updateDoc(target, {
  status: 'active', revision: 1, updatedAt: serverTimestamp(),
});
before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-algoroom',
    firestore: { rules: readFileSync(new URL('../../firestore.rules', import.meta.url), 'utf8') },
  });
});
after(async () => { await env?.cleanup(); });

test('owner creates, edits, pauses, republishes and deletes a listing', async () => {
  const id = 'listingLifecycle';
  const seller = env.authenticatedContext(owner);
  const other = env.authenticatedContext(buyer);
  const guest = env.unauthenticatedContext();
  const target = listing(seller, id);
  await assertFails(setDoc(listing(guest, id), fresh(id)));
  await assertFails(setDoc(listing(other, id), fresh(id)));
  await assertSucceeds(setDoc(target, fresh(id)));
  await assertFails(getDoc(listing(other, id)));
  await assertSucceeds(activate(target));
  await assertSucceeds(getDoc(listing(other, id)));
  await assertFails(getDoc(listing(guest, id)));
  await assertFails(updateDoc(listing(other, id), { title: 'Different', revision: 2, updatedAt: serverTimestamp() }));
  await assertFails(updateDoc(target, { userId: buyer, revision: 2, updatedAt: serverTimestamp() }));
  await assertSucceeds(updateDoc(target, { title: 'Edited', revision: 2, updatedAt: serverTimestamp() }));
  await assertSucceeds(updateDoc(target, { status: 'inactive', revision: 3, updatedAt: serverTimestamp() }));
  await assertFails(getDoc(listing(other, id)));
  await assertSucceeds(getDoc(target));
  await assertSucceeds(updateDoc(target, { status: 'active', revision: 4, updatedAt: serverTimestamp() }));
  await assertFails(deleteDoc(listing(other, id)));
  await assertSucceeds(updateDoc(target, { status: 'deleting', revision: 5, updatedAt: serverTimestamp() }));
  await assertSucceeds(deleteDoc(target));
});

test('accepts only Cloudinary photos owned by the listing author and queues deletions', async () => {
  const id = 'listingPhotos';
  const seller = env.authenticatedContext(owner);
  const other = env.authenticatedContext(buyer);
  const target = listing(seller, id);
  await assertSucceeds(setDoc(target, fresh(id)));
  const path = `algoroom/listings/${owner}/${id}/revision1-0`;
  const url = `https://res.cloudinary.com/demo/image/upload/v1700000000/${path}.jpg`;
  const withPhoto = (extra) => ({
    status: 'active', revision: 1, updatedAt: serverTimestamp(),
    imagePaths: [path], imageUrls: [url], coverImageUrl: url, ...extra,
  });
  // Someone else's folder, a non-Cloudinary host and a temporary blob URL are rejected.
  await assertFails(updateDoc(target, withPhoto({ imagePaths: [`algoroom/listings/${buyer}/${id}/revision1-0`] })));
  await assertFails(updateDoc(target, withPhoto({ imageUrls: [`https://example.com/${path}.jpg`], coverImageUrl: `https://example.com/${path}.jpg` })));
  await assertFails(updateDoc(target, withPhoto({ imageUrls: ['blob:https://x/abc'], coverImageUrl: 'blob:https://x/abc' })));
  await assertSucceeds(updateDoc(target, withPhoto({})));
  await assertSucceeds(updateDoc(target, { retiredPaths: [path] }));

  const queue = (ctx, uid, publicId) => doc(ctx.firestore(), 'photoDeletions', publicId.replaceAll('/', '__'));
  const entry = (uid, publicId) => ({ publicId, userId: uid, createdAt: serverTimestamp() });
  await assertSucceeds(setDoc(queue(seller, owner, path), entry(owner, path)));
  await assertFails(setDoc(queue(other, buyer, path), entry(buyer, path)));
  await assertFails(getDoc(queue(seller, owner, path)));
  await assertFails(deleteDoc(queue(seller, owner, path)));
});

test('counts one view per non-owner with an atomic receipt', async () => {
  const id = 'listingViews';
  const seller = env.authenticatedContext(owner);
  const other = env.authenticatedContext(buyer);
  const target = listing(seller, id);
  await assertSucceeds(setDoc(target, fresh(id)));
  await assertSucceeds(activate(target));
  const otherTarget = listing(other, id);
  const receipt = doc(otherTarget, 'views', buyer);
  await assertFails(updateDoc(otherTarget, { viewCount: 1 }));
  const batch = writeBatch(other.firestore());
  batch.set(receipt, { createdAt: serverTimestamp() });
  batch.update(otherTarget, { viewCount: 1 });
  await assertSucceeds(batch.commit());
  const repeated = writeBatch(other.firestore());
  repeated.set(receipt, { createdAt: serverTimestamp() });
  repeated.update(otherTarget, { viewCount: 2 });
  await assertFails(repeated.commit());
});

test('restricts conversations to the buyer and listing owner', async () => {
  const id = 'listingThread';
  const seller = env.authenticatedContext(owner);
  const other = env.authenticatedContext(buyer);
  const stranger = env.authenticatedContext('stranger');
  const target = listing(seller, id);
  await assertSucceeds(setDoc(target, fresh(id)));
  await assertSucceeds(activate(target));
  const thread = doc(other.firestore(), 'listingThreads', `${id}_${buyer}`);
  const message = doc(thread, 'messages', 'message1');
  await assertSucceeds(setDoc(thread, {
    listingId: id, listingTitle: 'Test listing', ownerId: owner, buyerId: buyer,
    participants: [owner, buyer], updatedAt: serverTimestamp(),
  }));
  await assertSucceeds(setDoc(message, { userId: buyer, body: 'Hello', createdAt: serverTimestamp() }));
  await assertFails(getDoc(doc(stranger.firestore(), message.path)));
  await assertSucceeds(getDoc(doc(seller.firestore(), message.path)));
});
