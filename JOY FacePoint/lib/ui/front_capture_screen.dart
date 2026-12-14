import 'dart:typed_data';

import 'package:flutter/material.dart';

import '../core/services/camera_check.dart';
import '../core/services/enrollment_service.dart';
import '../core/services/roster_service.dart';
import '../enrollment_screen.dart' show captureProblem, consentNotice;
import 'motion.dart';
import 'onboarding_widgets.dart';
import 'theme.dart';

/// What screen 12 hands on. The photo itself is not kept or sent; this is its face template.
typedef FrontCapture = ({List<double> embedding, String modelVersion});

enum _Step { consent, starting, live, capturing, review, submitting }

/// Screen 12, route `/front-face-capture`.
///
/// Checks run on the captured photo, not on the live preview: the engine has no live detection.
class FrontCaptureScreen extends StatefulWidget {
  final StaffMember member;
  final FaceCamera Function() camera;

  /// The on-device face engine.
  final Future<Map<String, dynamic>> Function(Uint8List photo) evaluate;

  /// Asks the server about this employee. Throws [RosterException].
  final Future<Eligibility> Function() verify;
  final bool preview;
  final void Function(FrontCapture capture) onAccepted;

  const FrontCaptureScreen({
    super.key,
    required this.member,
    required this.camera,
    required this.evaluate,
    required this.verify,
    required this.preview,
    required this.onAccepted,
  });

  @override
  State<FrontCaptureScreen> createState() => _FrontCaptureScreenState();
}

class _FrontCaptureScreenState extends State<FrontCaptureScreen> with WidgetsBindingObserver {
  _Step _step = _Step.consent;
  FaceCamera? _camera;
  CameraStatus? _problem;
  Uint8List? _photo;
  Map<String, dynamic> _result = const {};
  DateTime? _takenAt;
  String? _notice;
  bool _agreed = false;
  bool _suspended = false;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _release();
    _photo = null;
    super.dispose();
  }

  void _release() {
    _camera?.close();
    _camera = null;
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) {
      if (_suspended) _start();
      _suspended = false;
    } else if (_step == _Step.live || _step == _Step.capturing) {
      // Only an open camera: the permission dialog also makes the app inactive.
      _suspended = true;
      _release();
      setState(() => _step = _Step.starting);
    }
  }

  Future<void> _start() async {
    _release();
    setState(() {
      _step = _Step.starting;
      _problem = null;
      _photo = null;
      _notice = null;
    });
    final camera = _camera = widget.camera();
    CameraStatus status;
    try {
      status = await camera.open();
    } catch (_) {
      status = CameraStatus.failed;
    }
    if (!mounted || _camera != camera) return;
    setState(() {
      _step = _Step.live;
      _problem = status == CameraStatus.ready ? null : status;
    });
  }

  Future<void> _capture() async {
    final camera = _camera;
    if (_step != _Step.live || camera == null) return;
    setState(() {
      _step = _Step.capturing;
      _notice = null;
    });
    try {
      final photo = await camera.capture();
      final result = await widget.evaluate(photo);
      if (!mounted || _camera != camera) return;
      _release();
      setState(() {
        _photo = photo;
        _result = result;
        _takenAt = DateTime.now();
        _step = _Step.review;
      });
    } catch (_) {
      if (!mounted || _camera != camera) return;
      setState(() {
        _step = _Step.live;
        _notice = 'The photo could not be taken. Try again.';
      });
    }
  }

  Future<void> _accept() async {
    if (_step != _Step.review) return;
    setState(() {
      _step = _Step.submitting;
      _notice = null;
    });
    String? problem;
    try {
      await widget.verify();
    } on RosterException catch (e) {
      problem = '${enrollmentProblem(e)} The capture has not been submitted.';
    } catch (_) {
      problem = 'Something went wrong. The capture has not been submitted.';
    }
    if (!mounted) return;
    setState(() {
      _step = _Step.review;
      _notice = problem;
    });
    if (problem != null) return;
    widget.onAccepted((
      embedding: [for (final n in _result['embedding'] as List) (n as num).toDouble()],
      modelVersion: '${_result['modelVersion']}',
    ));
  }

  @override
  Widget build(BuildContext context) => Scaffold(
    backgroundColor: FacePointColors.navy,
    appBar: AppBar(
      backgroundColor: FacePointColors.navy,
      foregroundColor: Colors.white,
      title: const Text('Front Face Capture'),
      actions: [IconButton(tooltip: 'Camera help', icon: const Icon(Icons.help_outline), onPressed: _help)],
    ),
    body: SafeArea(
      child: LayoutBuilder(
        builder: (context, box) => SingleChildScrollView(
          padding: const EdgeInsets.all(16),
          child: Center(
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 560),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Text(
                    '${widget.member.name} · ${widget.member.code}',
                    textAlign: TextAlign.center,
                    style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w700),
                  ),
                  const Text(
                    'Step 1 of 3: front, then angles, then review',
                    textAlign: TextAlign.center,
                    style: TextStyle(color: FacePointColors.supporting, fontSize: 12.5),
                  ),
                  if (widget.preview)
                    const SetupNote('Preview sample: no camera and no photo.', FacePointColors.warning),
                  const SizedBox(height: 12),
                  AnimatedSwitcher(
                    duration: reducedMotion(context) ? Duration.zero : const Duration(milliseconds: 300),
                    child: _step == _Step.consent
                        ? _consent()
                        : KeyedSubtree(
                            key: ValueKey(_photo == null),
                            child: _photo == null ? _live(box.maxHeight * 0.62) : _review(box.maxHeight * 0.45),
                          ),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    ),
    bottomNavigationBar: _step == _Step.live && _problem == null || _step == _Step.capturing
        ? SafeArea(
            child: Padding(
              padding: const EdgeInsets.all(8),
              child: Center(
                heightFactor: 1,
                child: IconButton.filled(
                  tooltip: 'Capture Photo',
                  iconSize: 34,
                  padding: const EdgeInsets.all(16),
                  onPressed: _step == _Step.live ? _capture : null,
                  icon: _step == _Step.capturing
                      ? const SizedBox(width: 34, height: 34, child: CircularProgressIndicator())
                      : const Icon(Icons.camera_alt),
                ),
              ),
            ),
          )
        : null,
  );

  static const _white = TextStyle(color: Colors.white);

  Widget _consent() => SetupCard(
    icon: Icons.privacy_tip_outlined,
    title: 'Employee consent',
    children: [
      const Text(consentNotice),
      CheckboxListTile(
        contentPadding: EdgeInsets.zero,
        controlAffinity: ListTileControlAffinity.leading,
        value: _agreed,
        onChanged: (v) => setState(() => _agreed = v ?? false),
        title: const Text('The employee has read this and agrees.', style: TextStyle(fontSize: 13.5)),
      ),
      const SetupHint('The camera opens only after this. The server records it with the enrollment.'),
      const SizedBox(height: 10),
      FilledButton(onPressed: _agreed ? _start : null, child: const Text('Start Camera')),
    ],
  );

  Widget _live(double height) {
    final camera = _camera;
    final problem = _problem;
    final open = camera != null && problem == null && (_step == _Step.live || _step == _Step.capturing);
    return Column(
      children: [
        SizedBox(
          height: height.clamp(240, 640),
          child: problem != null
              ? Column(
                  mainAxisAlignment: MainAxisAlignment.center,
                  children: [
                    const Icon(Icons.no_photography_outlined, color: FacePointColors.warning, size: 48),
                    const SizedBox(height: 10),
                    Flexible(
                      child: SingleChildScrollView(
                        child: Text(problem.help, textAlign: TextAlign.center, style: _white),
                      ),
                    ),
                    const SizedBox(height: 10),
                    FilledButton(onPressed: _start, child: const Text('Retry')),
                  ],
                )
              : !open
              ? const Center(child: CircularProgressIndicator())
              : Stack(
                  alignment: Alignment.center,
                  children: [
                    ClipRRect(borderRadius: BorderRadius.circular(20), child: camera.preview()),
                    // A fixed guide: nothing is tracking the face.
                    const IgnorePointer(
                      child: FractionallySizedBox(
                        widthFactor: 0.6,
                        heightFactor: 0.75,
                        child: DecoratedBox(
                          decoration: ShapeDecoration(
                            shape: OvalBorder(side: BorderSide(color: FacePointColors.cyan, width: 3)),
                          ),
                        ),
                      ),
                    ),
                  ],
                ),
        ),
        const SizedBox(height: 10),
        if (problem == null) ...[
          Semantics(
            liveRegion: true,
            child: Text(
              _step == _Step.starting
                  ? 'Preparing front camera…'
                  : _step == _Step.capturing
                  ? 'Capturing image…'
                  : 'Position your face inside the frame.',
              textAlign: TextAlign.center,
              style: _white.copyWith(fontWeight: FontWeight.w700),
            ),
          ),
          const Text(
            'Look straight at the camera and hold still while your photo is taken.',
            textAlign: TextAlign.center,
            style: TextStyle(color: FacePointColors.supporting, fontSize: 13),
          ),
        ],
        if (_notice != null) SetupNote(_notice!, FacePointColors.warning),
      ],
    );
  }

  Widget _review(double height) {
    final problem = captureProblem(_result, const []);
    final faces = _result['faceCount'] as int? ?? 0;
    final liveness = (_result['livenessScore'] as num?) ?? 0;
    final busy = _step == _Step.submitting;
    final at = _takenAt!;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Text(
          'Review Your Photo',
          textAlign: TextAlign.center,
          style: _white.copyWith(fontSize: 20, fontWeight: FontWeight.w800),
        ),
        const Text(
          'Make sure your face is clearly visible and positioned correctly.',
          textAlign: TextAlign.center,
          style: TextStyle(color: FacePointColors.supporting),
        ),
        const SizedBox(height: 10),
        SizedBox(
          height: height.clamp(180, 520),
          child: Image.memory(
            _photo!,
            fit: BoxFit.contain,
            semanticLabel: 'The photo just taken',
            errorBuilder: (_, _, _) => const Icon(Icons.broken_image, color: Colors.white),
          ),
        ),
        const SizedBox(height: 10),
        SetupCard(
          icon: Icons.fact_check_outlined,
          title: 'Photo checks',
          children: [
            if (faces == 1) const CheckRow('One face found', CheckState.verified),
            if (faces == 1) CheckRow('Spoof check', liveness >= 0.80 ? CheckState.verified : CheckState.failed),
            if (problem != null) Text(problem, style: const TextStyle(color: FacePointColors.error)),
            SetupRow('Taken', '${clockText(at)} · JPEG · ${(_photo!.length / 1024).ceil()} KB'),
            const SetupHint('This is not yet an enrollment. The photo stays in memory and is not uploaded.'),
          ],
        ),
        if (_notice != null) SetupNote(_notice!, FacePointColors.warning),
        if (problem == null)
          FilledButton(
            onPressed: busy ? null : _accept,
            child: busy
                ? const SizedBox(width: 20, height: 20, child: CircularProgressIndicator(strokeWidth: 2.5))
                : const Text('Continue to Multi-Angle Capture', textAlign: TextAlign.center),
          ),
        const SizedBox(height: 8),
        OutlinedButton(
          style: OutlinedButton.styleFrom(foregroundColor: Colors.white),
          onPressed: busy ? null : _start,
          child: const Text('Retake Photo'),
        ),
      ],
    );
  }

  void _help() => showModalBottomSheet<void>(
    context: context,
    showDragHandle: true,
    builder: (context) => const SafeArea(
      child: SingleChildScrollView(
        padding: EdgeInsets.fromLTRB(24, 0, 24, 24),
        child: Text(
          'Keep your face centered, upright and at arm\'s length, with your eyes visible. Stand in good '
          'light without a bright window behind you. Only the employee should be in the frame.\n\n'
          'The photo is checked after it is taken; the live view does not detect faces.',
        ),
      ),
    ),
  );
}
