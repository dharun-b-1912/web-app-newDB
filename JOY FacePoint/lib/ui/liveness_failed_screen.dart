import 'package:flutter/material.dart';

import 'face_mismatch_screen.dart';

/// Screen 28, route `/liveness-failed`. Shown when the on-device live-presence check was not passed.
///
/// Shows no score and no reason, and records nothing. The check is passive, so no movement is asked for.
/// A retry starts a fresh scan, so the old evidence is never reused. shortcut: the terminal has no
/// server attempt count or cooldown to show, so retries are not limited here.
class LivenessFailedScreen extends StatelessWidget {
  final String action;
  final String location;
  final bool preview;
  final VoidCallback onRetry;
  final VoidCallback onCancel;

  const LivenessFailedScreen({
    super.key,
    required this.action,
    required this.location,
    required this.preview,
    required this.onRetry,
    required this.onCancel,
  });

  @override
  Widget build(BuildContext context) => VerificationRecoveryScreen(
    action: action,
    location: location,
    preview: preview,
    onRetry: onRetry,
    onCancel: onCancel,
    title: 'Liveness Verification Failed',
    message: "We couldn't complete the live-face verification. Please position yourself correctly and try again.",
    statusLabel: 'Verification Not Completed',
    resultTitle: 'Liveness Check',
    resultLines: const ['Not Completed', 'Your identity has not been verified yet. No attendance was recorded.'],
    previewNote: 'Preview: no liveness check was run.',
    assistance: 'Please contact your factory supervisor for assistance.',
    guidance: const [
      (Icons.center_focus_strong, 'Face positioning', [
        'Look directly at the camera.',
        'Keep your face within the scanning frame and fully visible.',
        'Stay still while the check runs. Nothing needs to be done with your face.',
      ]),
      (Icons.wb_sunny_outlined, 'Camera and surroundings', [
        'Avoid strong light directly behind you.',
        'Avoid strong shadows across your face.',
        'Keep a comfortable distance from the camera.',
        'Make sure nothing covers the camera lens.',
        'Make sure only you are in front of the camera.',
      ]),
    ],
  );
}
