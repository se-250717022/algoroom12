import 'dart:async';
import 'dart:convert';
import 'dart:typed_data';

import 'package:http/http.dart' as http;

/// Public Cloudinary settings. Neither value is a secret: the API secret is
/// never part of the app (see docs/CLOUDINARY_SETUP.md).
const cloudinaryCloudName = String.fromEnvironment('CLOUDINARY_CLOUD_NAME');
const cloudinaryUploadPreset = String.fromEnvironment(
  'CLOUDINARY_UPLOAD_PRESET',
);

typedef UploadedImage = ({
  String publicId,
  String url,
  int? width,
  int? height,
  int? bytes,
});

class CloudinaryException implements Exception {
  const CloudinaryException(this.message);
  final String message;

  @override
  String toString() => 'CloudinaryException: $message';
}

class CloudinaryUploader {
  CloudinaryUploader({
    this.cloudName = cloudinaryCloudName,
    this.uploadPreset = cloudinaryUploadPreset,
    http.Client? client,
  }) : _client = client ?? http.Client();

  final String cloudName;
  final String uploadPreset;
  final http.Client _client;

  bool get configured =>
      cloudName.trim().isNotEmpty && uploadPreset.trim().isNotEmpty;

  /// Uploads [bytes] with the unsigned preset under the given [publicId] and
  /// returns the permanent https URL. The caller stores only that URL and the
  /// public id, never the picture itself.
  Future<UploadedImage> upload(
    Uint8List bytes, {
    required String publicId,
  }) async {
    if (!configured) {
      throw const CloudinaryException('Cloudinary is not configured');
    }
    final request =
        http.MultipartRequest(
            'POST',
            Uri.parse(
              'https://api.cloudinary.com/v1_1/${cloudName.trim()}/image/upload',
            ),
          )
          ..fields['upload_preset'] = uploadPreset.trim()
          ..fields['public_id'] = publicId
          ..files.add(
            http.MultipartFile.fromBytes('file', bytes, filename: 'photo.jpg'),
          );
    final http.Response response;
    try {
      response = await http.Response.fromStream(
        await _client.send(request).timeout(const Duration(seconds: 90)),
      );
    } catch (error) {
      throw CloudinaryException('Network error: ${error.runtimeType}');
    }
    Map<String, dynamic> body;
    try {
      body = jsonDecode(utf8.decode(response.bodyBytes)) as Map<String, dynamic>;
    } catch (_) {
      throw CloudinaryException('Unexpected response (${response.statusCode})');
    }
    if (response.statusCode != 200) {
      final error = body['error'];
      throw CloudinaryException(
        error is Map && error['message'] is String
            ? error['message'] as String
            : 'Upload failed (${response.statusCode})',
      );
    }
    final id = body['public_id'];
    final url = body['secure_url'];
    if (id is! String ||
        url is! String ||
        !url.startsWith('https://res.cloudinary.com/')) {
      throw const CloudinaryException('Invalid upload response');
    }
    return (
      publicId: id,
      url: url,
      width: body['width'] as int?,
      height: body['height'] as int?,
      bytes: body['bytes'] as int?,
    );
  }
}

/// Smaller, cached variant of a stored Cloudinary URL (done by Cloudinary,
/// nothing is re-uploaded). Other URLs are returned unchanged.
String cloudinaryThumb(String url, {int width = 800}) {
  const marker = '/image/upload/';
  final at = url.indexOf(marker);
  if (!url.startsWith('https://res.cloudinary.com/') || at < 0) return url;
  final head = url.substring(0, at + marker.length);
  return '${head}c_limit,w_$width,q_auto,f_auto/${url.substring(at + marker.length)}';
}
