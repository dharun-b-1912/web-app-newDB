import 'package:camera/camera.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:zxing2/qrcode.dart';

class CameraDenied implements Exception {
  const CameraDenied();
}

class CameraMissing implements Exception {
  const CameraMissing();
}

/// What the scanner screen needs from a camera.
abstract class QrCamera {
  /// Starts the camera and reports every code it reads.
  Future<void> open(void Function(String code) onCode);

  /// Throws when the device has no flashlight.
  Future<void> setTorch(bool on);
  Widget preview();
  Future<void> close();
}

/// The brightness plane of one camera frame.
typedef QrFrame = ({Uint8List bytes, int width, int height, int rowStride});

/// The text of the QR code in [frame], or null.
String? decodeQr(QrFrame frame) {
  final pixels = Int32List(frame.width * frame.height);
  for (var y = 0; y < frame.height; y++) {
    final from = y * frame.rowStride, to = y * frame.width;
    for (var x = 0; x < frame.width; x++) {
      final grey = frame.bytes[from + x];
      pixels[to + x] = 0xFF000000 | grey << 16 | grey << 8 | grey;
    }
  }
  try {
    final source = RGBLuminanceSource(frame.width, frame.height, pixels);
    return QRCodeReader().decode(BinaryBitmap(HybridBinarizer(source))).text;
  } catch (_) {
    return null;
  }
}

/// The rear camera of this device.
class DeviceQrCamera implements QrCamera {
  CameraController? _controller;
  bool _closed = false;
  bool _decoding = false;
  DateTime _last = DateTime(0);

  @override
  Future<void> open(void Function(String code) onCode) async {
    _closed = false;
    try {
      final cameras = await availableCameras();
      if (cameras.isEmpty) throw const CameraMissing();
      final rear = cameras.firstWhere((c) => c.lensDirection == CameraLensDirection.back, orElse: () => cameras.first);
      final controller =
          CameraController(rear, ResolutionPreset.medium, enableAudio: false, imageFormatGroup: ImageFormatGroup.yuv420);
      await controller.initialize();
      // Closed while the permission dialog or the camera was still opening.
      if (_closed) return await controller.dispose();
      _controller = controller;
      await controller.startImageStream((image) => _read(image, onCode));
    } on CameraException catch (e) {
      await close();
      throw e.code.startsWith('CameraAccess') ? const CameraDenied() : const CameraMissing();
    } on CameraMissing {
      rethrow;
    } catch (_) {
      await close();
      throw const CameraMissing();
    }
  }

  Future<void> _read(CameraImage image, void Function(String) onCode) async {
    if (_decoding || DateTime.now().difference(_last) < const Duration(milliseconds: 300)) return;
    _decoding = true;
    final plane = image.planes.first;
    final code = await compute(
        decodeQr, (bytes: plane.bytes, width: image.width, height: image.height, rowStride: plane.bytesPerRow));
    _last = DateTime.now();
    _decoding = false;
    if (code != null && !_closed) onCode(code);
  }

  @override
  Future<void> setTorch(bool on) async => _controller!.setFlashMode(on ? FlashMode.torch : FlashMode.off);

  @override
  Widget preview() {
    final controller = _controller;
    if (controller == null) return const SizedBox.expand();
    return ClipRect(
      child: FittedBox(fit: BoxFit.cover, child: SizedBox(width: 100, child: CameraPreview(controller))),
    );
  }

  @override
  Future<void> close() async {
    _closed = true;
    final controller = _controller;
    _controller = null;
    await controller?.dispose();
  }
}
