import 'package:flutter/material.dart';

import '../core/services/camera_check.dart';
import '../core/services/enrollment_service.dart';
import '../core/services/roster_service.dart';
import 'motion.dart';
import 'onboarding_widgets.dart';
import 'theme.dart';

/// Screen 11, route `/enrollment-preparation`. Takes no picture and sends none.
///
/// The server has no enrollment session: it sees nothing until the enrollment itself.
class EnrollmentPreparationScreen extends StatefulWidget {
  final StaffMember member;
  final String factory;

  /// Asks the server about this employee. Throws [RosterException].
  final Future<Eligibility> Function() verify;
  final Future<CameraStatus> Function() checkCamera;
  final bool preview;
  final VoidCallback onStart;
  final VoidCallback onDone;

  const EnrollmentPreparationScreen({
    super.key,
    required this.member,
    required this.factory,
    required this.verify,
    required this.checkCamera,
    required this.preview,
    required this.onStart,
    required this.onDone,
  });

  @override
  State<EnrollmentPreparationScreen> createState() => _EnrollmentPreparationScreenState();
}

class _EnrollmentPreparationScreenState extends State<EnrollmentPreparationScreen> {
  Eligibility? _data;
  String? _error;
  String? _notice;
  CameraStatus? _camera;
  bool _checkingCamera = false;
  bool _ready = false;
  bool _starting = false;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<Eligibility?> _ask() async {
    try {
      return await widget.verify();
    } on RosterException catch (e) {
      _error = enrollmentProblem(e);
    } catch (_) {
      _error = 'Something went wrong. Try again.';
    }
    return null;
  }

  Future<void> _load() async {
    setState(() => _error = null);
    final data = await _ask();
    if (mounted) setState(() => _data = data);
  }

  Future<CameraStatus> _checkCamera() async {
    setState(() => _checkingCamera = true);
    CameraStatus status;
    try {
      status = await widget.checkCamera();
    } catch (_) {
      status = CameraStatus.failed;
    }
    if (mounted) {
      setState(() {
        _camera = status;
        _checkingCamera = false;
      });
    }
    return status;
  }

  Future<void> _start() async {
    if (_starting) return;
    setState(() {
      _starting = true;
      _notice = null;
    });
    final shown = _data!;
    final fresh = await _ask();
    if (!mounted) return;
    var go = false;
    if (fresh != null && fresh.enrolled != shown.enrolled) {
      _ready = false;
      _notice = 'The enrollment status changed on the server. Review it and confirm again.';
    } else if (fresh != null) {
      go = await _checkCamera() == CameraStatus.ready;
    }
    if (!mounted) return;
    setState(() {
      _starting = false;
      _data = fresh;
    });
    if (go) widget.onStart();
  }

  void _back() => Navigator.of(context).maybePop();

  @override
  Widget build(BuildContext context) {
    final data = _data;
    return SetupScaffold(
      title: 'Prepare for Face Enrollment',
      subtitle: 'Follow these simple steps before capturing your face.',
      children: [
        if (widget.preview) const SetupNote('Preview sample: no camera is used.', FacePointColors.warning),
        const EnrollmentStages(current: 3),
        ...data != null
            ? _content(data)
            : _error != null
            ? [
                const Icon(Icons.error_outline, size: 40, color: FacePointColors.error),
                const SizedBox(height: 8),
                Semantics(
                  liveRegion: true,
                  child: Text(
                    _error!,
                    textAlign: TextAlign.center,
                    style: const TextStyle(fontWeight: FontWeight.w700),
                  ),
                ),
                const SizedBox(height: 14),
                FilledButton(onPressed: _load, child: const Text('Retry')),
                TextButton(onPressed: _back, child: const Text('Back to Employee Verification')),
                TextButton(onPressed: widget.onDone, child: const Text('Go to kiosk')),
              ]
            : const [
                SizedBox(height: 40),
                Center(child: CircularProgressIndicator()),
                SizedBox(height: 14),
                Text('Preparing employee enrollment…', textAlign: TextAlign.center),
              ],
      ],
    );
  }

  static const _instructions = [
    (Icons.face_outlined, 'Face the camera', 'Look directly at the camera and keep your face centered.'),
    (
      Icons.visibility_outlined,
      'Remove obstructions',
      'Make sure your face is clearly visible, where reasonably possible. Religious, cultural and medical items '
          'follow your organization\'s policy; ask your administrator.',
    ),
    (Icons.wb_sunny_outlined, 'Good lighting', 'Stand in a well-lit area. Avoid strong backlight and deep shadows.'),
    (Icons.sentiment_neutral, 'Natural expression', 'Keep a neutral expression and look toward the camera.'),
    (Icons.pan_tool_outlined, 'Keep still', 'Avoid sudden movements while the camera captures your face.'),
  ];

  List<Widget> _content(Eligibility data) {
    final member = widget.member;
    final camera = _camera;
    final cameraReady = camera == CameraStatus.ready;
    CheckState cameraState() =>
        camera == null ? CheckState.pending : (cameraReady ? CheckState.completed : CheckState.failed);
    return [
      Entrance(
        child: SetupCard(
          icon: Icons.badge_outlined,
          title: 'Employee Being Enrolled',
          children: [
            SetupRow('Name', member.name),
            SetupRow('Employee code', member.code),
            SetupRow('Department', data.department),
            SetupRow('Factory', widget.factory),
            SetupRow('Enrollment type', data.enrolled ? 'Re-enrollment' : 'New enrollment'),
            const SetupRow('Consent', 'Asked at face capture'),
          ],
        ),
      ),
      Entrance(
        index: 1,
        child: SetupCard(
          icon: Icons.lightbulb_outline,
          title: 'Before You Begin',
          children: [
            const Center(child: _FaceGuide()),
            const SizedBox(height: 8),
            const SetupHint(
              'Face inside the frame, head and shoulders visible, camera at about eye level and at '
              'arm\'s length. These are instructions: nothing is being checked yet.',
            ),
            for (final (icon, title, text) in _instructions)
              ListTile(
                contentPadding: EdgeInsets.zero,
                leading: Icon(icon, color: FacePointColors.deepEmerald),
                title: Text(title, style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 14)),
                subtitle: Text(text),
              ),
          ],
        ),
      ),
      Entrance(
        index: 2,
        child: SetupCard(
          icon: Icons.photo_camera_front_outlined,
          title: 'Camera Readiness',
          children: [
            Semantics(
              liveRegion: true,
              child: Text(
                _checkingCamera
                    ? 'Checking…'
                    : camera == null
                    ? 'Not checked'
                    : camera.label,
                style: TextStyle(
                  fontWeight: FontWeight.w800,
                  color: cameraReady
                      ? FacePointColors.success
                      : camera == null
                      ? FacePointColors.lightSecondaryText
                      : FacePointColors.error,
                ),
              ),
            ),
            const SizedBox(height: 4),
            SetupHint(
              camera == null || cameraReady
                  ? 'The front camera is opened to check it, then closed. No picture is taken. Android may ask for '
                        'permission.'
                  : camera.help,
            ),
            const SizedBox(height: 8),
            OutlinedButton(
              onPressed: _checkingCamera ? null : _checkCamera,
              child: Text(camera == null ? 'Check Camera' : 'Check Again'),
            ),
          ],
        ),
      ),
      Entrance(
        index: 3,
        child: SetupCard(
          icon: Icons.checklist,
          title: 'Enrollment Checklist',
          children: [
            const CheckRow('Employee identity confirmed by you', CheckState.completed),
            const CheckRow('Employee eligibility confirmed', CheckState.verified),
            const CheckRow('Biometric consent', CheckState.attention, note: 'At face capture'),
            CheckRow('Camera permission granted', cameraState()),
            CheckRow('Front camera available', cameraState()),
            CheckRow('Instructions reviewed', _ready ? CheckState.completed : CheckState.pending),
          ],
        ),
      ),
      CheckboxListTile(
        contentPadding: EdgeInsets.zero,
        controlAffinity: ListTileControlAffinity.leading,
        value: _ready,
        onChanged: _starting ? null : (v) => setState(() => _ready = v ?? false),
        title: const Text(
          'I understand the face enrollment instructions and am ready to proceed.',
          style: TextStyle(fontSize: 13.5),
        ),
        subtitle: const Text('This is not biometric consent.'),
      ),
      if (_notice != null) SetupNote(_notice!, FacePointColors.error),
      PressScale(
        child: FilledButton(
          onPressed: cameraReady && _ready && !_starting ? _start : null,
          child: _starting
              ? const SizedBox(width: 20, height: 20, child: CircularProgressIndicator(strokeWidth: 2.5))
              : const Text('Start Face Capture'),
        ),
      ),
      TextButton(onPressed: _starting ? null : _back, child: const Text('Back to Employee Verification')),
    ];
  }
}

/// A plain head-and-shoulders outline; deliberately nobody's face.
class _FaceGuide extends StatelessWidget {
  const _FaceGuide();

  @override
  Widget build(BuildContext context) => Semantics(
    image: true,
    label: 'A person centered inside an oval camera frame',
    child: Container(
      width: 130,
      height: 165,
      decoration: const ShapeDecoration(
        color: FacePointColors.lightBackground,
        shape: OvalBorder(side: BorderSide(color: FacePointColors.aiCyan, width: 3)),
      ),
      child: const Icon(Icons.person, size: 96, color: FacePointColors.lightSecondaryText),
    ),
  );
}
