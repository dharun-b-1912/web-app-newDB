import 'dart:async';
import 'dart:typed_data';

import 'package:flutter/material.dart';

import '../core/services/camera_check.dart';
import '../core/services/enrollment_service.dart';
import '../core/services/roster_service.dart';
import '../enrollment_screen.dart' show captureProblem, consentNotice;
import 'motion.dart';
import 'onboarding_widgets.dart';
import 'theme.dart';

/// One capture. The template is what gets sent; the photo stays in memory for the review.
typedef FaceCapture = ({List<double> embedding, String modelVersion, Uint8List photo, DateTime takenAt});

/// The server enrolls exactly three templates.
enum FaceAngle {
  front(
    'Front View',
    'Position your face inside the frame.',
    'Look straight at the camera and hold still while your photo is taken.',
    Icons.face,
  ),
  left(
    'Left View',
    'Turn Your Face Slightly Left',
    'Slowly turn your head to the left while keeping your face inside the frame.',
    Icons.arrow_back,
  ),
  right(
    'Right View',
    'Turn Your Face Slightly Right',
    'Slowly turn your head to the right and keep your face within the frame.',
    Icons.arrow_forward,
  );

  final String label;
  final String instruction;
  final String help;
  final IconData icon;
  const FaceAngle(this.label, this.instruction, this.help, this.icon);
}

enum _Step { consent, starting, live, capturing, review, submitting, summary }

/// Screen 12, route `/front-face-capture`, and with [front] set screen 13, route
/// `/multi-angle-face-capture`.
///
/// Checks run on the captured photo, not on the live preview: the engine has no live detection and no
/// head-angle estimate.
class FaceCaptureScreen extends StatefulWidget {
  final StaffMember member;

  /// The capture from screen 12. Null on screen 12 itself.
  final FaceCapture? front;
  final FaceCamera Function() camera;

  /// The on-device face engine.
  final Future<Map<String, dynamic>> Function(Uint8List photo) evaluate;

  /// Asks the server about this employee. Throws [RosterException].
  final Future<Eligibility> Function() verify;
  final bool preview;

  /// The front capture alone on screen 12; front, left and right on screen 13, where answering with a
  /// [FaceAngle] retakes that view.
  final FutureOr<Object?> Function(List<FaceCapture> captures) onDone;

  const FaceCaptureScreen({
    super.key,
    required this.member,
    this.front,
    required this.camera,
    required this.evaluate,
    required this.verify,
    required this.preview,
    required this.onDone,
  });

  @override
  State<FaceCaptureScreen> createState() => _FaceCaptureScreenState();
}

class _FaceCaptureScreenState extends State<FaceCaptureScreen> with WidgetsBindingObserver {
  _Step _step = _Step.consent;
  FaceCamera? _camera;
  CameraStatus? _problem;
  Uint8List? _photo;
  Map<String, dynamic> _result = const {};
  DateTime? _takenAt;
  String? _notice;
  bool _agreed = false;
  bool _suspended = false;
  final Map<FaceAngle, FaceCapture> _accepted = {};
  late FaceAngle _angle = widget.front == null ? FaceAngle.front : FaceAngle.left;

  bool get _angles => widget.front != null;
  FaceAngle? get _pending => [FaceAngle.left, FaceAngle.right].where((a) => !_accepted.containsKey(a)).firstOrNull;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    // Consent and permission were both given for the front view.
    if (_angles) _start();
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
    final capture = (
      embedding: [for (final n in _result['embedding'] as List) (n as num).toDouble()],
      modelVersion: '${_result['modelVersion']}',
      photo: _photo!,
      takenAt: _takenAt!,
    );
    if (!_angles) {
      widget.onDone([capture]);
      return;
    }
    setState(() {
      _accepted[_angle] = capture;
      _photo = null;
      _step = _Step.summary;
    });
  }

  void _take(FaceAngle angle) {
    _angle = angle;
    _start();
  }

  Future<void> _leave() async {
    final discard = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        title: const Text('Discard the captured angles?'),
        content: const Text('They have not been submitted and will be lost.'),
        actions: [
          TextButton(onPressed: () => Navigator.pop(context, false), child: const Text('Keep capturing')),
          TextButton(onPressed: () => Navigator.pop(context, true), child: const Text('Discard')),
        ],
      ),
    );
    if (discard == true && mounted) Navigator.of(context).pop();
  }

  @override
  Widget build(BuildContext context) => PopScope(
    canPop: _accepted.isEmpty,
    onPopInvokedWithResult: (didPop, _) {
      if (!didPop) _leave();
    },
    child: _screen(context),
  );

  Widget _screen(BuildContext context) => Scaffold(
    backgroundColor: FacePointColors.navy,
    appBar: AppBar(
      backgroundColor: FacePointColors.navy,
      foregroundColor: Colors.white,
      title: Text(_angles ? 'Multi-Angle Face Capture' : 'Front Face Capture'),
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
                  Text(
                    _angles
                        ? 'Follow the guidance to capture the required facial views.'
                        : 'Step 1 of 3: front, then angles, then review',
                    textAlign: TextAlign.center,
                    style: const TextStyle(color: FacePointColors.supporting, fontSize: 12.5),
                  ),
                  if (widget.preview)
                    const SetupNote('Preview sample: no camera and no photo.', FacePointColors.warning),
                  const SizedBox(height: 12),
                  AnimatedSwitcher(
                    duration: reducedMotion(context) ? Duration.zero : const Duration(milliseconds: 300),
                    child: _step == _Step.consent
                        ? _consent()
                        : _step == _Step.summary
                        ? _summary()
                        : KeyedSubtree(
                            key: ValueKey((_angle, _photo == null)),
                            child: _photo == null
                                ? _live(box.maxHeight * (_angles ? 0.52 : 0.62))
                                : _review(box.maxHeight * 0.45),
                          ),
                  ),
                  if (_angles && _step != _Step.summary) _progress(),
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
                  tooltip: _angles ? 'Capture ${_angle.label}' : 'Capture Photo',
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
          if (_angles) Icon(_angle.icon, color: FacePointColors.cyan, size: 36, semanticLabel: _angle.instruction),
          Semantics(
            liveRegion: true,
            child: Text(
              _step == _Step.starting
                  ? 'Preparing front camera…'
                  : _step == _Step.capturing
                  ? 'Capturing image…'
                  : _angle.instruction,
              textAlign: TextAlign.center,
              style: _white.copyWith(fontWeight: FontWeight.w700),
            ),
          ),
          Text(
            _angle.help,
            textAlign: TextAlign.center,
            style: const TextStyle(color: FacePointColors.supporting, fontSize: 13),
          ),
          if (_angles) Text('Capture ${_angle.label}', style: _white),
        ],
        if (_notice != null) SetupNote(_notice!, FacePointColors.warning),
      ],
    );
  }

  Widget _review(double height) {
    final front = widget.front;
    final problem = captureProblem(_result, [
      if (front != null) front.embedding,
      for (final MapEntry(:key, :value) in _accepted.entries)
        if (key != _angle) value.embedding,
    ]);
    final faces = _result['faceCount'] as int? ?? 0;
    final liveness = (_result['livenessScore'] as num?) ?? 0;
    final busy = _step == _Step.submitting;
    final at = _takenAt!;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Text(
          _angles ? 'Review This Capture' : 'Review Your Photo',
          textAlign: TextAlign.center,
          style: _white.copyWith(fontSize: 20, fontWeight: FontWeight.w800),
        ),
        Text(
          _angles
              ? '${_angle.label}: check that your face is clear and positioned correctly.'
              : 'Make sure your face is clearly visible and positioned correctly.',
          textAlign: TextAlign.center,
          style: const TextStyle(color: FacePointColors.supporting),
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
            if (_angles) const SetupHint('The head angle is not measured: check it in the photo.'),
          ],
        ),
        if (_notice != null) SetupNote(_notice!, FacePointColors.warning),
        if (problem == null)
          FilledButton(
            onPressed: busy ? null : _accept,
            child: busy
                ? const SizedBox(width: 20, height: 20, child: CircularProgressIndicator(strokeWidth: 2.5))
                : Text(_angles ? 'Use This Photo' : 'Continue to Multi-Angle Capture', textAlign: TextAlign.center),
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

  Future<void> _reviewAll() async {
    final answer = await widget.onDone([widget.front!, _accepted[FaceAngle.left]!, _accepted[FaceAngle.right]!]);
    if (!mounted || answer is! FaceAngle) return;
    // The front view belongs to screen 12.
    if (answer == FaceAngle.front) return Navigator.of(context).pop();
    _take(answer);
  }

  Widget _progress() => SetupCard(
    icon: Icons.checklist,
    title: 'Capture Progress',
    children: [
      for (final a in FaceAngle.values)
        CheckRow(
          a.label,
          a == FaceAngle.front || _accepted.containsKey(a) ? CheckState.completed : CheckState.pending,
          note: a == _angle && _step != _Step.summary ? 'Current' : null,
        ),
    ],
  );

  Widget _summary() {
    final next = _pending;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        _progress(),
        FilledButton(
          onPressed: next != null ? () => _take(next) : _reviewAll,
          child: Text(next != null ? 'Continue to Next Angle' : 'Review All Captures'),
        ),
        for (final a in _accepted.keys)
          TextButton(
            style: TextButton.styleFrom(foregroundColor: Colors.white),
            onPressed: () => _take(a),
            child: Text('Retake ${a.label}'),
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
