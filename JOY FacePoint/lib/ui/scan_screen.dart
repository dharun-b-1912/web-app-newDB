import 'package:flutter/material.dart';

import '../core/models/terminal_models.dart';
import 'brand.dart';
import 'motion.dart';
import 'theme.dart';

/// Live scan: camera with a face frame, then the verifying view while the frame is checked.
class ScanScreen extends StatelessWidget {
  final AttendanceAction action;
  final Widget camera;
  final bool busy;
  final VoidCallback? onCapture;
  final VoidCallback onClose;

  /// Preview-mode controls; null on a real terminal.
  final Widget? extra;

  const ScanScreen({
    super.key,
    required this.action,
    required this.camera,
    required this.busy,
    required this.onCapture,
    required this.onClose,
    this.extra,
  });

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: FacePointColors.navy,
      body: SafeArea(
        child: Center(
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 480),
            child: Column(
              children: [
                _header(),
                Expanded(
                  child: AnimatedSwitcher(
                    duration: reducedMotion(context) ? Duration.zero : const Duration(milliseconds: 250),
                    child: busy ? _verifying() : _camera(),
                  ),
                ),
                _bottom(),
              ],
            ),
          ),
        ),
      ),
    );
  }

  Widget _header() => Padding(
        padding: const EdgeInsets.fromLTRB(8, 6, 8, 10),
        child: Row(
          children: [
            IconButton(
              onPressed: busy ? null : onClose,
              tooltip: 'Cancel',
              icon: const Icon(Icons.close, color: Colors.white),
            ),
            Expanded(
              child: Column(
                children: [
                  const Text('Face Verification',
                      textAlign: TextAlign.center,
                      style: TextStyle(fontSize: 22, fontWeight: FontWeight.w800, color: Colors.white)),
                  Text('${action.label}: position your face inside the frame',
                      textAlign: TextAlign.center, style: const TextStyle(fontSize: 13, color: Colors.white70)),
                ],
              ),
            ),
            const SizedBox(width: 48),
          ],
        ),
      );

  Widget _camera() => Padding(
        key: const ValueKey('camera'),
        padding: const EdgeInsets.symmetric(horizontal: 12),
        child: ClipRRect(
          borderRadius: BorderRadius.circular(22),
          child: Stack(
            fit: StackFit.expand,
            children: [
              camera,
              // Only the frame breathes; the camera underneath is not rebuilt.
              Center(
                child: FractionallySizedBox(
                  widthFactor: 0.7,
                  heightFactor: 0.68,
                  child: ScanGlow(
                    builder: (context, t) => CustomPaint(
                      painter: BracketPainter(const Color(0xFF22E06B).withValues(alpha: 0.65 + 0.35 * t), stroke: 7),
                    ),
                  ),
                ),
              ),
            ],
          ),
        ),
      );

  // The native check is one call, so no step is ticked before the result is known.
  Widget _verifying() => LayoutBuilder(
        key: const ValueKey('verifying'),
        builder: (context, box) => SingleChildScrollView(
          child: ConstrainedBox(
            constraints: BoxConstraints(minHeight: box.maxHeight),
            child: const Column(
              mainAxisAlignment: MainAxisAlignment.center,
              children: [
                SizedBox.square(
                  dimension: 150,
                  child: Stack(
                    fit: StackFit.expand,
                    alignment: Alignment.center,
                    children: [
                      CircularProgressIndicator(color: FacePointColors.cyan, strokeWidth: 6),
                      Center(child: FaceMark(size: 76, color: FacePointColors.cyan)),
                    ],
                  ),
                ),
                SizedBox(height: 22),
                Text('Verifying Identity...',
                    style: TextStyle(fontSize: 22, fontWeight: FontWeight.w800, color: Colors.white)),
                SizedBox(height: 14),
                _Step('Face quality'),
                _Step('Liveness (anti-spoof)'),
                _Step('Matching with employee records'),
              ],
            ),
          ),
        ),
      );

  Widget _bottom() => Padding(
        padding: const EdgeInsets.fromLTRB(14, 12, 14, 12),
        child: Column(
          children: [
            if (!busy)
              Container(
                padding: const EdgeInsets.symmetric(vertical: 10),
                decoration: BoxDecoration(
                  color: const Color(0x80102C4C),
                  borderRadius: BorderRadius.circular(14),
                  border: Border.all(color: Colors.white24),
                ),
                child: const Row(
                  children: [
                    _Tip(Icons.center_focus_weak, 'Keep face\ncentered'),
                    _Tip(Icons.wb_sunny_outlined, 'Good\nlighting'),
                    _Tip(Icons.person_outline, 'Only\nyour face'),
                  ],
                ),
              ),
            const SizedBox(height: 12),
            SizedBox.square(
              dimension: 72,
              child: busy
                  ? const SizedBox(key: Key('capture'))
                  : IconButton.filled(
                      key: const Key('capture'),
                      onPressed: onCapture,
                      tooltip: 'Capture',
                      iconSize: 34,
                      style: IconButton.styleFrom(side: const BorderSide(color: Colors.white, width: 3)),
                      icon: const Icon(Icons.camera_alt),
                    ),
            ),
            if (extra != null && !busy) Padding(padding: const EdgeInsets.only(top: 8), child: extra),
          ],
        ),
      );
}

class _Step extends StatelessWidget {
  final String label;
  const _Step(this.label);

  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.symmetric(vertical: 5),
        child: Text(label, style: const TextStyle(color: Colors.white70, fontSize: 14)),
      );
}

class _Tip extends StatelessWidget {
  final IconData icon;
  final String label;
  const _Tip(this.icon, this.label);

  @override
  Widget build(BuildContext context) => Expanded(
        child: Column(
          children: [
            Icon(icon, color: Colors.white, size: 26),
            const SizedBox(height: 6),
            Text(label, textAlign: TextAlign.center, style: const TextStyle(color: Colors.white, fontSize: 12)),
          ],
        ),
      );
}
