import 'dart:async';
import 'dart:typed_data';

import 'package:flutter/material.dart';

import '../core/services/camera_check.dart';
import '../core/services/liveness_check.dart';
import 'camera_error_screen.dart';
import 'brand.dart';
import 'motion.dart';
import 'theme.dart';

/// Screen 18, route `/liveness-challenge`. Takes photos until the on-device model accepts a live face.
///
/// Passive: there is nothing to blink or turn. It does not identify anyone or record attendance.
class LivenessScreen extends StatefulWidget {
  final String action;
  final String location;

  /// No camera and no check; a labelled button stands in.
  final bool preview;
  final bool required;
  final double threshold;
  final FaceCamera Function() camera;
  final Future<Map<String, dynamic>> Function(Uint8List photo) evaluate;

  /// Called once, after the camera has been released. The evidence is null in preview.
  final void Function(LivenessEvidence evidence) onAccepted;
  final VoidCallback onCancel;

  /// A real look at the face found no live presence: Screen 28 takes over, after the camera is released.
  final VoidCallback onFailed;

  /// The camera could not start or broke: Screen 29 takes over, after the camera is released.
  final void Function(CameraErrorKind kind) onProblem;

  const LivenessScreen({
    super.key,
    required this.action,
    required this.location,
    required this.preview,
    required this.required,
    required this.threshold,
    required this.camera,
    required this.evaluate,
    required this.onAccepted,
    required this.onFailed,
    required this.onProblem,
    required this.onCancel,
  });

  @override
  State<LivenessScreen> createState() => _LivenessScreenState();
}

class _LivenessScreenState extends State<LivenessScreen> with WidgetsBindingObserver {
  static const _gap = Duration(milliseconds: 400);
  static const _idleLimit = Duration(seconds: 45);

  FaceCamera? _camera;
  bool _open = false;
  CameraStatus? _problem;
  late LivenessCheck _check;
  LivenessState _state = LivenessState.checking;
  Timer? _idle;
  Timer? _next;
  bool _suspended = false;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _check = LivenessCheck(required: widget.required, threshold: widget.threshold);
    if (widget.preview) {
      _waitThenCancel();
    } else {
      _start();
    }
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _idle?.cancel();
    _release();
    super.dispose();
  }

  /// A kiosk left on this screen goes back to idle.
  void _waitThenCancel() {
    _idle?.cancel();
    _idle = Timer(_idleLimit, () {
      if (mounted) widget.onCancel();
    });
  }

  Future<void> _release() async {
    _next?.cancel();
    final camera = _camera;
    _camera = null;
    _open = false;
    await camera?.close();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (widget.preview || _state == LivenessState.accepted) return;
    if (state == AppLifecycleState.resumed) {
      if (_suspended) _start();
      _suspended = false;
    } else if (_open) {
      _suspended = true;
      _release();
      setState(() {});
    }
  }

  Future<void> _start() async {
    await _release();
    if (!mounted) return;
    _waitThenCancel();
    setState(() {
      _problem = null;
      _state = LivenessState.checking;
      _check = LivenessCheck(required: widget.required, threshold: widget.threshold);
    });
    final camera = _camera = widget.camera();
    final status = await camera.open().catchError((Object _) => CameraStatus.failed);
    if (!mounted || _camera != camera) return;
    setState(() {
      _open = status == CameraStatus.ready;
      _problem = _open ? null : status;
    });
    if (_open) {
      _next = Timer(_gap, () => _shoot(camera));
    } else {
      await _release();
      if (mounted) widget.onProblem(cameraErrorKind(status));
    }
  }

  /// One photo at a time; the next is taken only after this one was judged.
  Future<void> _shoot(FaceCamera camera) async {
    Map<String, dynamic> shot;
    try {
      final photo = await camera.capture();
      if (!mounted || _camera != camera) return;
      shot = await widget.evaluate(photo);
    } catch (_) {
      if (!mounted || _camera != camera) return;
      await _release();
      if (!mounted) return;
      setState(() => _problem = CameraStatus.failed);
      return widget.onProblem(CameraErrorKind.startFailed);
    }
    if (!mounted || _camera != camera) return;
    final state = _check.add(shot);
    setState(() => _state = state);
    switch (state) {
      case LivenessState.checking || LivenessState.noFace:
        _next = Timer(_gap, () => _shoot(camera));
      case LivenessState.rejected:
        _idle?.cancel();
        await _release();
        if (mounted) widget.onFailed();
      case LivenessState.unavailable:
        _release();
      case LivenessState.accepted:
        _idle?.cancel();
        await _release();
        if (mounted) widget.onAccepted(_check.evidence!);
    }
  }

  String? get _error =>
      _problem?.help ??
      switch (_state) {
        LivenessState.unavailable => 'Unable to start liveness verification.',
        _ => null,
      };

  String get _status => _error != null
      ? ''
      : widget.preview
      ? 'Preview: no camera, so liveness is not checked.'
      : switch (_state) {
          LivenessState.accepted => 'Live presence check passed on this device.',
          _ when !_open => 'Starting camera…',
          LivenessState.noFace => 'Keep one face clearly in view.',
          _ => 'Checking. Hold still.',
        };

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
                    '${widget.location}\n${widget.action} · Step 2: liveness',
                    style: const TextStyle(color: Colors.white70, fontSize: 12.5),
                  ),
                ),
                IconButton(
                  tooltip: 'Cancel verification',
                  onPressed: widget.onCancel,
                  icon: const Icon(Icons.close, color: Colors.white),
                ),
              ],
            ),
            const SizedBox(height: 8),
            const Text(
              'Look Straight at the Camera',
              textAlign: TextAlign.center,
              style: TextStyle(color: Colors.white, fontSize: 22, fontWeight: FontWeight.w800),
            ),
            const SizedBox(height: 6),
            Text(
              widget.required
                  ? 'Checked on this device · not verified by the server'
                  : 'Liveness check is turned off for this terminal',
              textAlign: TextAlign.center,
              style: const TextStyle(color: FacePointColors.warning, fontSize: 12.5),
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
            if (widget.preview)
              Padding(
                padding: const EdgeInsets.only(top: 8),
                child: FilledButton(
                  onPressed: () =>
                      widget.onAccepted((embedding: const [], score: 0, modelVersion: 'preview', at: DateTime.now())),
                  child: const Text('Continue (preview)'),
                ),
              ),
            TextButton(
              onPressed: widget.onCancel,
              style: TextButton.styleFrom(foregroundColor: Colors.white),
              child: const Text('Cancel Verification'),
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
            const Icon(Icons.gpp_maybe_outlined, color: FacePointColors.error, size: 48),
            const SizedBox(height: 10),
            Text(
              error,
              textAlign: TextAlign.center,
              style: const TextStyle(color: Colors.white, fontSize: 16),
            ),
            const SizedBox(height: 10),
            FilledButton(onPressed: _start, child: const Text('Try Again')),
          ],
        ),
      );
    }
    final accepted = _state == LivenessState.accepted;
    if (accepted) return const Icon(Icons.check_circle, color: FacePointColors.aiCyan, size: 96);
    // Rejected: the camera is released and Screen 28 is opening.
    if (_state == LivenessState.rejected) return const CircularProgressIndicator();
    if (!widget.preview && !_open) return const CircularProgressIndicator();
    return Stack(
      alignment: Alignment.center,
      children: [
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
                builder: (context, t) => CustomPaint(
                  painter: BracketPainter(FacePointColors.aiCyan.withValues(alpha: 0.65 + 0.35 * t), stroke: 6),
                ),
              ),
            ),
          ),
        ),
      ],
    );
  }
}
