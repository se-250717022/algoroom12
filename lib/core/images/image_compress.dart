import 'dart:math' as math;
import 'dart:typed_data';

import 'package:image/image.dart' as image;

/// Decodes a picked image (JPEG, PNG, WebP...), fixes its orientation, limits
/// it to 1600 px and re-encodes it as a metadata-free JPEG of at most 2 MB.
/// Returns null for unsupported or oversized input. Safe to run in `compute`.
Uint8List? compressImage(Uint8List bytes) {
  final decoder = image.findDecoderForData(bytes);
  final info = decoder?.startDecode(bytes);
  if (decoder == null || info == null || info.width * info.height > 20000000) {
    return null;
  }
  final decoded = decoder.decodeFrame(0);
  if (decoded == null) return null;
  final upright = image.bakeOrientation(decoded);
  final resized = math.max(upright.width, upright.height) <= 1600
      ? upright
      : image.copyResize(
          upright,
          width: upright.width >= upright.height ? 1600 : null,
          height: upright.height > upright.width ? 1600 : null,
        );
  // Recreate from pixels to avoid publishing camera metadata or GPS coordinates.
  final pixels = resized.convert(format: image.Format.uint8, numChannels: 3);
  final rgb = pixels.getBytes(order: image.ChannelOrder.rgb);
  final clean = image.Image.fromBytes(
    width: pixels.width,
    height: pixels.height,
    bytes: rgb.buffer,
    bytesOffset: rgb.offsetInBytes,
    numChannels: 3,
  );
  final jpeg = image.encodeJpg(clean, quality: 78);
  return jpeg.length <= 2 * 1024 * 1024 ? jpeg : null;
}
