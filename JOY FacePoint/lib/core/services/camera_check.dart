import 'dart:io';
import 'dart:typed_data';

import 'package:camera/camera.dart';
import 'package:flutter/services.dart' show DeviceOrientation;
import 'package:flutter/widgets.dart';

enum CameraStatus {
  ready('Ready', ''),
  denied(
    'Requires permission',
    'Camera access is required. If no prompt appears, allow Camera for JOY FacePoint in Android settings.',
  ),
  noCamera('Unavailable', 'A supported camera could not be found on this device.'),
  noFront('Unavailable', 'This device does not have an available front-facing camera.'),
  failed('Failed', 'The camera could not be initialized.');

  final String label;
  final String help;
  const CameraStatus(this.label, this.help);
}

// Android does not say whether a denial is permanent, so both read as `denied`.
CameraStatus cameraFailure(CameraException e) =>
    e.code.startsWith('CameraAccess') ? CameraStatus.denied : CameraStatus.failed;

/// The bytes of a just-taken photo. Its file is deleted: face images must not pile up on the device.
Future<Uint8List> readAndDelete(XFile photo) async {
  try {
    return await photo.readAsBytes();
  } finally {
    try {
      await File(photo.path).delete();
    } catch (_) {}
  }
}

/// The front camera, opened for one use.
abstract class FaceCamera {
  /// Asks for permission if needed.
  Future<CameraStatus> open();
  Widget preview();
  Future<Uint8List> capture();
  Future<void> close();
}

/// One preview frame as the sensor delivered it; [rotation] turns it upright, clockwise.
typedef LiveFrame = ({
  List<({Uint8List bytes, int rowStride, int pixelStride})> planes,
  int width,
  int height,
  int rotation,
});

/// The front camera delivering frames as well.
abstract class LiveCamera implements FaceCamera {
  /// Calls [onFrame] for every frame until [close].
  Future<void> stream(void Function(LiveFrame) onFrame);
}

class DeviceFaceCamera implements LiveCamera {
  CameraController? _controller;
  bool _closed = false;

  @override
  Future<CameraStatus> open() async {
    try {
      final cameras = await availableCameras();
      if (cameras.isEmpty) return CameraStatus.noCamera;
      final front = cameras.where((c) => c.lensDirection == CameraLensDirection.front);
      if (front.isEmpty) return CameraStatus.noFront;
      final controller = CameraController(
        front.first,
        ResolutionPreset.medium,
        enableAudio: false,
        imageFormatGroup: ImageFormatGroup.yuv420,
      );
      await controller.initialize().timeout(const Duration(seconds: 30));
      // Closed while the permission dialog was up.
      if (_closed) {
        await controller.dispose();
        return CameraStatus.failed;
      }
      _controller = controller;
      return CameraStatus.ready;
    } on CameraException catch (e) {
      return cameraFailure(e);
    } catch (_) {
      return CameraStatus.failed;
    }
  }

  @override
  Widget preview() => CameraPreview(_controller!);

  @override
  Future<void> stream(void Function(LiveFrame) onFrame) async {
    final controller = _controller!;
    await controller.startImageStream((image) {
      const turns = {
        DeviceOrientation.portraitUp: 0,
        DeviceOrientation.landscapeLeft: 90,
        DeviceOrientation.portraitDown: 180,
        DeviceOrientation.landscapeRight: 270,
      };
      // A front sensor turns with the device.
      final rotation =
          (controller.description.sensorOrientation + turns[controller.value.deviceOrientation]!) % 360;
      onFrame((
        planes: [
          for (final p in image.planes)
            (bytes: p.bytes, rowStride: p.bytesPerRow, pixelStride: p.bytesPerPixel ?? 1),
        ],
        width: image.width,
        height: image.height,
        rotation: rotation,
      ));
    });
  }

  @override
  Future<Uint8List> capture() async => readAndDelete(await _controller!.takePicture());

  @override
  Future<void> close() async {
    _closed = true;
    final controller = _controller;
    _controller = null;
    await controller?.dispose();
  }
}

/// Opens the front camera and closes it again. Takes no picture.
Future<CameraStatus> checkFrontCamera() async {
  final camera = DeviceFaceCamera();
  try {
    return await camera.open();
  } finally {
    await camera.close();
  }
}

/// Whether there is a front camera at all, without opening it or asking for permission. Null if there is.
Future<CameraStatus?> missingFrontCamera() async {
  try {
    final cameras = await availableCameras();
    if (cameras.isEmpty) return CameraStatus.noCamera;
    return cameras.any((c) => c.lensDirection == CameraLensDirection.front) ? null : CameraStatus.noFront;
  } catch (_) {
    return null;
  }
}
