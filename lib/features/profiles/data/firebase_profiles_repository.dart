import 'dart:typed_data';

import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:firebase_core/firebase_core.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/domain/user_intent.dart';
import '../../../core/storage/cloudinary_uploader.dart';
import '../../authentication/data/firebase_auth_repository.dart';
import '../domain/user_profile.dart';

final profilesRepositoryProvider = FutureProvider<FirebaseProfilesRepository?>((
  ref,
) async {
  if (ref.watch(signedInProvider).value != true) return null;
  final auth = await ref.watch(authRepositoryProvider.future);
  final user = auth?.user;
  if (auth == null || user == null) return null;
  return FirebaseProfilesRepository(
    FirebaseFirestore.instanceFor(app: Firebase.app()),
    user.uid,
  );
});

/// The signed-in user's own profile. `null` data means no document yet.
final myProfileProvider = StreamProvider<UserProfile?>((ref) async* {
  final repository = await ref.watch(profilesRepositoryProvider.future);
  if (repository == null) {
    yield null;
    return;
  }
  yield* repository.watch(repository.uid);
});

final peopleProvider = StreamProvider.autoDispose<List<UserProfile>>((
  ref,
) async* {
  final repository = await ref.watch(profilesRepositoryProvider.future);
  if (repository != null) yield* repository.watchPeople();
});

final personProvider = StreamProvider.autoDispose.family<UserProfile?, String>((
  ref,
  uid,
) async* {
  final repository = await ref.watch(profilesRepositoryProvider.future);
  if (repository != null) yield* repository.watch(uid);
});

class FirebaseProfilesRepository {
  FirebaseProfilesRepository(this._db, this.uid);

  final FirebaseFirestore _db;
  final String uid;

  DocumentReference<Map<String, dynamic>> _profile(String id) =>
      _db.collection('profiles').doc(id);

  UserProfile? _parse(DocumentSnapshot<Map<String, dynamic>> snapshot) {
    final data = snapshot.data();
    if (data == null) return null;
    return UserProfile(
      uid: snapshot.id,
      name: data['name'] as String? ?? '',
      age: data['age'] as int?,
      city: data['city'] as String? ?? '',
      bio: data['bio'] as String? ?? '',
      intent: UserIntent.values
          .where((value) => value.name == data['intent'])
          .firstOrNull,
      university: data['university'] as String? ?? '',
      skills: [...?(data['skills'] as List?)?.whereType<String>()],
      interests: [...?(data['interests'] as List?)?.whereType<String>()],
      photoUrl: data['photoUrl'] as String?,
      photoPublicId: data['photoPublicId'] as String?,
      completed: data['profileCompleted'] == true,
    );
  }

  Stream<UserProfile?> watch(String id) => _profile(id).snapshots().map(_parse);

  /// Only completed profiles are ever listed.
  Stream<List<UserProfile>> watchPeople() => _db
      .collection('profiles')
      .where('profileCompleted', isEqualTo: true)
      .limit(200)
      .snapshots()
      .map(
        (query) =>
            [
              for (final doc in query.docs)
                if (_parse(doc) case final profile?) profile,
            ]..sort(
              (a, b) => a.name.toLowerCase().compareTo(b.name.toLowerCase()),
            ),
      );

  final _uploader = CloudinaryUploader();
  bool get canUpload => _uploader.configured;

  /// Saves the profile. A picked [newPhoto] is uploaded to Cloudinary and only
  /// its URL is stored. [removePhoto] goes back to [googlePhotoUrl]. Replaced
  /// uploads are queued in `photoDeletions` for the scheduled cleanup job.
  Future<void> save(
    UserProfile profile, {
    String? email,
    String? phone,
    String? googlePhotoUrl,
    Uint8List? newPhoto,
    bool removePhoto = false,
  }) async {
    final ref = _profile(uid);
    final existing = await ref.get();
    final oldPublicId = existing.data()?['photoPublicId'] as String?;
    var photoUrl = existing.data()?['photoUrl'] as String? ?? googlePhotoUrl;
    var publicId = oldPublicId;
    if (newPhoto != null) {
      if (!canUpload) throw StateError('Cloudinary is not configured');
      final id = 'algoroom/profiles/$uid/${_db.collection('profiles').doc().id}';
      final uploaded = await _uploader.upload(newPhoto, publicId: id);
      if (uploaded.publicId != id) {
        throw StateError('Cloudinary returned an unexpected public id');
      }
      photoUrl = uploaded.url;
      publicId = id;
    } else if (removePhoto) {
      photoUrl = googlePhotoUrl;
      publicId = null;
    }
    final complete = UserProfile.isComplete(
      name: profile.name,
      age: profile.age,
      city: profile.city,
      bio: profile.bio,
      intent: profile.intent,
    );
    final batch = _db.batch();
    batch.set(ref, {
      'uid': uid,
      'name': profile.name.trim(),
      'age': profile.age,
      'city': profile.city.trim(),
      'bio': profile.bio.trim(),
      'intent': profile.intent?.name,
      'university': profile.university.trim(),
      'skills': profile.skills,
      'interests': profile.interests,
      'photoUrl': photoUrl,
      'photoPublicId': publicId,
      'profileCompleted': complete,
      'createdAt': existing.exists
          ? existing.data()!['createdAt']
          : FieldValue.serverTimestamp(),
      'updatedAt': FieldValue.serverTimestamp(),
    });
    // Contact details stay in a document only the owner can read.
    batch.set(_db.collection('profilePrivate').doc(uid), {
      'email': email,
      'phone': phone,
      'updatedAt': FieldValue.serverTimestamp(),
    });
    await batch.commit();
    if (oldPublicId != null && oldPublicId != publicId) {
      try {
        await _db
            .collection('photoDeletions')
            .doc(oldPublicId.replaceAll('/', '__'))
            .set({
              'publicId': oldPublicId,
              'userId': uid,
              'createdAt': FieldValue.serverTimestamp(),
            });
      } catch (_) {
        // The cleanup job also removes unreferenced files after a day.
      }
    }
  }
}
