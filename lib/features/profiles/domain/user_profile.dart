import '../../../core/domain/user_intent.dart';

export '../../../core/domain/user_intent.dart';

class UserProfile {
  const UserProfile({
    required this.uid,
    required this.name,
    required this.age,
    required this.city,
    required this.bio,
    required this.intent,
    this.university = '',
    this.skills = const [],
    this.interests = const [],
    this.photoUrl,
    this.photoPublicId,
    this.completed = false,
  });

  final String uid;
  final String name;
  final int? age;
  final String city;
  final String bio;
  final UserIntent? intent;
  final String university;
  final List<String> skills;
  final List<String> interests;
  final String? photoUrl;

  /// Cloudinary public id of an uploaded photo (null: Google photo or none).
  final String? photoPublicId;
  final bool completed;

  /// A profile is complete only when every required field is filled in.
  static bool isComplete({
    required String name,
    required int? age,
    required String city,
    required String bio,
    required UserIntent? intent,
  }) =>
      name.trim().length >= 2 &&
      age != null &&
      age >= 18 &&
      age <= 99 &&
      city.trim().isNotEmpty &&
      bio.trim().length >= 10 &&
      intent != null;

  /// "a, b ,c" becomes ['a', 'b', 'c'] (empty items dropped, at most 15).
  static List<String> parseTags(String input) => [
    for (final part in input.split(RegExp(r'[,\n]')))
      if (part.trim().isNotEmpty && part.trim().length <= 40) part.trim(),
  ].take(15).toList();
}
