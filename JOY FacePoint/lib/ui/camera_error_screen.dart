import 'package:flutter/material.dart';

import '../core/services/camera_check.dart';
import 'face_mismatch_screen.dart';
import 'theme.dart';

/// The camera problems the app really tells apart today.
enum CameraErrorKind { permission, unavailable, startFailed, detector }

CameraErrorKind cameraErrorKind(CameraStatus status) => switch (status) {
  CameraStatus.denied => CameraErrorKind.permission,
  CameraStatus.noCamera || CameraStatus.noFront => CameraErrorKind.unavailable,
  _ => CameraErrorKind.startFailed,
};

/// Screen 29, route `/camera-error`. Shown when the camera or the face detector could not start.
///
/// It shows no raw error. Lighting, blur and face-count hints stay live on Screen 17 because the app
/// does not report them as errors. Enrolment capture keeps its own inline camera message. A retry
/// goes back through the screen it came from, so liveness and identity limits are not reset.
class CameraErrorScreen extends StatelessWidget {
  final String action;
  final String location;
  final bool preview;
  final CameraErrorKind kind;
  final VoidCallback onRetry;
  final VoidCallback onSettings;
  final VoidCallback onCancel;

  const CameraErrorScreen({
    super.key,
    required this.action,
    required this.location,
    required this.preview,
    required this.kind,
    required this.onRetry,
    required this.onSettings,
    required this.onCancel,
  });

  @override
  Widget build(BuildContext context) {
    final (title, message, state, tips) = switch (kind) {
      CameraErrorKind.permission => (
        'Camera Permission Required',
        'Please allow camera access to continue.',
        CameraStatus.denied.label,
        [
          'Allow JOY FacePoint to use the camera.',
          'If no prompt appears, open Camera Settings and allow Camera.',
          'Come back here when you are done.',
        ],
      ),
      CameraErrorKind.unavailable => (
        'Camera Unavailable',
        "We couldn't find a working front camera on this device.",
        CameraStatus.noCamera.label,
        ['Make sure no other app is using the camera.', 'Try again.', 'If it keeps happening, contact your factory administrator.'],
      ),
      CameraErrorKind.startFailed => (
        'Unable to Start Camera',
        "We couldn't start the camera. Please try again.",
        CameraStatus.failed.label,
        ['Make sure no other app is using the camera.', 'Try again.', 'If it keeps happening, contact your factory administrator.'],
      ),
      CameraErrorKind.detector => (
        'Face Detection Unavailable',
        "Face detection couldn't be started. Please try again.",
        'Detection unavailable',
        ['Try again.', 'If it keeps happening, contact your factory administrator.'],
      ),
    };
    return VerificationRecoveryScreen(
      action: action,
      location: location,
      preview: preview,
      onRetry: onRetry,
      onCancel: onCancel,
      onSettings: kind == CameraErrorKind.permission ? onSettings : null,
      accent: FacePointColors.error,
      title: title,
      message: message,
      statusLabel: 'Camera Not Ready',
      resultTitle: 'Camera',
      resultLines: [state, 'No attendance was recorded.'],
      previewNote: 'Preview: no camera was started.',
      retryLine: 'Please try again.',
      assistance: 'Please contact your factory supervisor for assistance.',
      guidance: [(Icons.videocam_off_outlined, 'What to do', tips)],
    );
  }
}
