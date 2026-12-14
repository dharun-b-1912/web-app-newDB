import 'package:flutter/material.dart';

import '../core/models/terminal_models.dart';
import 'theme.dart';

/// Live scan: the camera fills the screen behind a face frame.
class ScanScreen extends StatelessWidget {
  final AttendanceAction action;
  final Widget camera;
  final bool busy;
  final VoidCallback? onCapture;
  final VoidCallback onClose;

  const ScanScreen({
    super.key,
    required this.action,
    required this.camera,
    required this.busy,
    required this.onCapture,
    required this.onClose,
  });

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: FacePointColors.navy,
      body: SafeArea(
        child: Column(
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(8, 4, 8, 8),
              child: Row(
                children: [
                  IconButton(
                    onPressed: busy ? null : onClose,
                    tooltip: 'Cancel',
                    icon: const Icon(Icons.close, color: Colors.white),
                  ),
                  Expanded(
                    child: Text(
                      action.label,
                      textAlign: TextAlign.center,
                      style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w700, color: Colors.white),
                    ),
                  ),
                  const SizedBox(width: 48),
                ],
              ),
            ),
            Expanded(
              child: Stack(
                fit: StackFit.expand,
                children: [
                  camera,
                  Center(
                    child: FractionallySizedBox(
                      widthFactor: 0.66,
                      heightFactor: 0.7,
                      child: CustomPaint(painter: _CornersPainter(busy ? FacePointColors.cyan : FacePointColors.success)),
                    ),
                  ),
                ],
              ),
            ),
            Padding(
              padding: const EdgeInsets.all(16),
              child: Column(
                children: [
                  Semantics(
                    liveRegion: true,
                    child: Text(
                      busy ? 'Verifying identity...' : 'Look at the camera. Only your face in the frame.',
                      textAlign: TextAlign.center,
                      style: const TextStyle(color: Colors.white, fontSize: 15),
                    ),
                  ),
                  const SizedBox(height: 12),
                  SizedBox(
                    height: 72,
                    width: 72,
                    child: busy
                        ? const Padding(
                            key: Key('capture'),
                            padding: EdgeInsets.all(12),
                            child: CircularProgressIndicator(color: FacePointColors.cyan),
                          )
                        : IconButton.filled(
                            key: const Key('capture'),
                            onPressed: onCapture,
                            tooltip: 'Capture',
                            iconSize: 34,
                            icon: const Icon(Icons.camera_alt),
                          ),
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _CornersPainter extends CustomPainter {
  final Color color;
  const _CornersPainter(this.color);

  @override
  void paint(Canvas canvas, Size size) {
    final paint = Paint()
      ..color = color
      ..style = PaintingStyle.stroke
      ..strokeCap = StrokeCap.round
      ..strokeWidth = 5;
    final arm = size.shortestSide * 0.18;
    for (final (x, dx) in [(0.0, arm), (size.width, -arm)]) {
      for (final (y, dy) in [(0.0, arm), (size.height, -arm)]) {
        canvas.drawPath(
          Path()
            ..moveTo(x + dx, y)
            ..lineTo(x, y)
            ..lineTo(x, y + dy),
          paint,
        );
      }
    }
  }

  @override
  bool shouldRepaint(_CornersPainter old) => old.color != color;
}
