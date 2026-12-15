import 'dart:async';

import 'package:flutter/material.dart';

import '../core/services/camera_check.dart';
import '../core/services/face_position.dart';
import 'camera_error_screen.dart';
import 'brand.dart';
import 'motion.dart';
import 'theme.dart';

/// Screen 17, route `/live-face-detection`. Finds one well placed face on the live preview.
///
/// Detection only: it does not identify anyone, check liveness or record attendance.
class LiveDetectionScreen extends StatefulWidget {
  final String action;
  final String location;

  /// No camera and no detection; a labelled button stands in.
  final bool preview;
  final LiveCamera Function() camera;
  final Future<FaceFrame> Function(LiveFrame frame) detect;

  /// Called once, after the camera has been released.
  final VoidCallback onReady;

  /// The camera or detector could not start: Screen 29 takes over, after the camera is released.
  final void Function(CameraErrorKind kind) onProblem;
  final VoidCallback onCancel;

  const LiveDetectionScreen({
    super.key,
    required this.action,
    required this.location,
    required this.preview,
    required this.camera,
    required this.detect,
    required this.onReady,
    required this.onProblem,
    required this.onCancel,
  });

  @override
  State<LiveDetectionScreen> createState() => _LiveDetectionScreenState();
}

class _LiveDetectionScreenState extends State<LiveDetectionScreen> with WidgetsBindingObserver {
  static const _frameGap = Duration(milliseconds: 150);
  static const _idleLimit = Duration(seconds: 45);
  static const _detectorTries = 3;

  LiveCamera? _camera;
  bool _open = false;
  CameraStatus? _problem;
  bool _detectorFailed = false;
  Steadiness _steady = Steadiness();
  Timer? _idle;
  bool _checking = false;
  int _failures = 0;
  bool _done = false;
  bool _suspended = false;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _waitForSomeone();
    if (!widget.preview) _start();
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _idle?.cancel();
    _release();
    super.dispose();
  }

  /// A kiosk nobody stands in front of goes back to idle.
  void _waitForSomeone() {
    _idle?.cancel();
    _idle = Timer(_idleLimit, () {
      if (mounted && !_done) widget.onCancel();
    });
  }

  Future<void> _release() async {
    final camera = _camera;
    _camera = null;
    _open = false;
    await camera?.close();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (widget.preview || _done) return;
    if (state == AppLifecycleState.resumed) {
      if (_suspended) _start();
      _suspended = false;
    } else if (_open) {
      // Only an open camera: the permission dialog also makes the app inactive.
      _suspended = true;
      _release();
      setState(() {});
    }
  }

  Future<void> _start() async {
    await _release();
    if (!mounted) return;
    setState(() {
      _problem = null;
      _detectorFailed = false;
      _failures = 0;
      _checking = false;
      _steady = Steadiness();
    });
    final camera = _camera = widget.camera();
    var status = CameraStatus.failed;
    try {
      status = await camera.open();
      if (status == CameraStatus.ready && mounted && _camera == camera) {
        await camera.stream((frame) => _check(camera, frame));
      }
    } catch (_) {
      status = CameraStatus.failed;
    }
    if (!mounted || _camera != camera) return;
    setState(() {
      _open = status == CameraStatus.ready;
      _problem = _open ? null : status;
    });
    if (!_open) {
      await _release();
      if (mounted) widget.onProblem(cameraErrorKind(status));
    }
  }

  /// One frame at a time; the rest are dropped.
  Future<void> _check(LiveCamera camera, LiveFrame frame) async {
    if (_checking || _done || _camera != camera) return;
    _checking = true;
    try {
      final found = await widget.detect(frame);
      if (!mounted || _camera != camera) return;
      _failures = 0;
      final hint = assess(found);
      if (found.faces.isNotEmpty) _waitForSomeone();
      final go = _steady.add(hint);
      setState(() {});
      if (go) return await _proceed();
    } catch (_) {
      if (!mounted || _camera != camera) return;
      if (++_failures >= _detectorTries) {
        await _release();
        if (!mounted) return;
        setState(() => _detectorFailed = true);
        return widget.onProblem(CameraErrorKind.detector);
      }
    }
    await Future<void>.delayed(_frameGap);
    if (_camera == camera) _checking = false;
  }

  Future<void> _proceed() async {
    if (_done) return;
    _done = true;
    _idle?.cancel();
    await _release();
    if (mounted) widget.onReady();
  }

  Color get _frameColor => switch (_steady.shown) {
    FaceHint.ready => FacePointColors.electricLime,
    FaceHint.none => FacePointColors.aiCyan,
    FaceHint.multiple || FaceHint.dark || FaceHint.bright => FacePointColors.warning,
    _ => FacePointColors.warning,
  };

  String? get _error => _detectorFailed ? 'Face detection could not be started.' : _problem?.help;

  String get _status => _error != null
      ? ''
      : widget.preview
      ? 'Preview: no camera, so no face is detected.'
      : !_open
      ? 'Starting camera…'
      : _steady.shown.message;

  @override
  Widget build(BuildContext context) => KioskScaffold(
    body: SafeArea(
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          children: [
            Row(
              children: [
                const FaceMark(size: 32, color: FacePointColors.aiCyan),
                const SizedBox(width: 10),
                Expanded(
                  child: Text(
                    '${widget.location}\n${widget.action} · Step 1: face detection',
                    style: const TextStyle(color: Colors.white70, fontSize: 12.5),
                  ),
                ),
                IconButton(
                  tooltip: 'Cancel scan',
                  onPressed: widget.onCancel,
                  icon: const Icon(Icons.close, color: Colors.white),
                ),
              ],
            ),
            const SizedBox(height: 8),
            const Text(
              'Position Your Face',
              textAlign: TextAlign.center,
              style: TextStyle(color: Colors.white, fontSize: 22, fontWeight: FontWeight.w800),
            ),
            const SizedBox(height: 10),
            Expanded(child: Center(child: _view())),
            const SizedBox(height: 10),
            Semantics(
              liveRegion: true,
              child: AnimatedSwitcher(
                duration: reducedMotion(context) ? Duration.zero : const Duration(milliseconds: 250),
                child: Text(
                  _status,
                  key: ValueKey(_status),
                  textAlign: TextAlign.center,
                  style: const TextStyle(color: Colors.white, fontSize: 18, fontWeight: FontWeight.w700),
                ),
              ),
            ),
            const SizedBox(height: 6),
            const Text(
              'Stand in front of the camera, keep your face in the frame and look straight ahead.',
              textAlign: TextAlign.center,
              style: TextStyle(color: FacePointColors.darkSecondaryText, fontSize: 13),
            ),
            if (widget.preview)
              Padding(
                padding: const EdgeInsets.only(top: 8),
                child: FilledButton(onPressed: _proceed, child: const Text('Continue (preview)')),
              ),
            TextButton(
              onPressed: widget.onCancel,
              style: TextButton.styleFrom(foregroundColor: Colors.white),
              child: const Text('Cancel Scan'),
            ),
          ],
        ),
      ),
    ),
  );

  Widget _view() {
    final error = _error;
    if (error != null) {
      return SingleChildScrollView(
        child: Column(
          children: [
            const Icon(Icons.no_photography_outlined, color: FacePointColors.warning, size: 48),
            const SizedBox(height: 10),
            Text(
              error,
              textAlign: TextAlign.center,
              style: const TextStyle(color: Colors.white),
            ),
            const SizedBox(height: 10),
            FilledButton(onPressed: _start, child: const Text('Retry')),
          ],
        ),
      );
    }
    if (!widget.preview && !_open) return const CircularProgressIndicator();
    return Stack(
      alignment: Alignment.center,
      children: [
        // The preview keeps its own shape; the frame is sized from it.
        ClipRRect(
          borderRadius: BorderRadius.circular(22),
          child: widget.preview
              ? const AspectRatio(
                  aspectRatio: 3 / 4,
                  child: ColoredBox(color: FacePointColors.darkElevatedSurface),
                )
              : _camera!.preview(),
        ),
        Positioned.fill(
          child: IgnorePointer(
            child: FractionallySizedBox(
              widthFactor: 0.7,
              heightFactor: 0.7,
              child: ScanGlow(
                builder: (context, t) =>
                    CustomPaint(painter: BracketPainter(_frameColor.withValues(alpha: 0.65 + 0.35 * t), stroke: 6)),
              ),
            ),
          ),
        ),
      ],
    );
  }
}
