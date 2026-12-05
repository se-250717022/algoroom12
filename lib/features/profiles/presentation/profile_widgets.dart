import 'dart:typed_data';

import 'package:material_ui/material_ui.dart';

import '../../../core/domain/user_intent.dart';
import '../../../core/storage/cloudinary_uploader.dart';
import '../../../l10n/app_localizations.dart';

export '../../../core/domain/user_intent.dart';

String intentLabel(AppLocalizations strings, UserIntent intent) =>
    switch (intent) {
      UserIntent.hasRoom => strings.hasRoom,
      UserIntent.needsRoom => strings.needsRoom,
      UserIntent.findTogether => strings.findTogether,
    };

class ProfileAvatar extends StatelessWidget {
  const ProfileAvatar({
    super.key,
    required this.name,
    this.photoUrl,
    this.bytes,
    this.radius = 20,
  });

  final String name;
  final String? photoUrl;

  /// A picked but not yet uploaded photo; takes priority over [photoUrl].
  final Uint8List? bytes;
  final double radius;

  @override
  Widget build(BuildContext context) {
    final initial = name.trim().isEmpty ? '?' : name.trim().substring(0, 1);
    final url = photoUrl;
    return CircleAvatar(
      radius: radius,
      foregroundImage: bytes != null
          ? MemoryImage(bytes!)
          : url == null || url.isEmpty
          ? null
          : NetworkImage(cloudinaryThumb(url, width: (radius * 4).ceil())),
      onForegroundImageError: bytes != null || url == null ? null : (_, _) {},
      child: Text(initial.toUpperCase()),
    );
  }
}
