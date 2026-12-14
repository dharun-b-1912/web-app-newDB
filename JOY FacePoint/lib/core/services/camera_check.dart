import 'package:camera/camera.dart';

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

/// Opens the front camera, which asks for permission if needed, and closes it again. Takes no picture.
Future<CameraStatus> checkFrontCamera() async {
  CameraController? controller;
  try {
    final cameras = await availableCameras();
    if (cameras.isEmpty) return CameraStatus.noCamera;
    final front = cameras.where((c) => c.lensDirection == CameraLensDirection.front);
    if (front.isEmpty) return CameraStatus.noFront;
    controller = CameraController(front.first, ResolutionPreset.medium, enableAudio: false);
    await controller.initialize().timeout(const Duration(seconds: 30));
    return CameraStatus.ready;
  } on CameraException catch (e) {
    return cameraFailure(e);
  } catch (_) {
    return CameraStatus.failed;
  } finally {
    await controller?.dispose();
  }
}
