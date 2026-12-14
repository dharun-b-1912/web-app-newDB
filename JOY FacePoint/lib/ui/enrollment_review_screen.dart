import 'package:flutter/material.dart';

import '../core/services/enrollment_service.dart';
import '../core/services/roster_service.dart';
import 'face_capture_screen.dart';
import 'motion.dart';
import 'onboarding_widgets.dart';
import 'theme.dart';

/// Screen 14, route `/enrollment-review`.
///
/// The server sees nothing until Submit: there are no image uploads and no enrollment session. Pops with a
/// [FaceAngle] when that view is to be retaken.
class EnrollmentReviewScreen extends StatefulWidget {
  final StaffMember member;
  final String factory;
  final String organization;

  /// Front, left, right.
  final List<FaceCapture> captures;

  /// Asks the server about this employee. Throws [RosterException].
  final Future<Eligibility> Function() verify;

  /// Completes only when the server has accepted the enrollment. Throws [RosterException].
  final Future<void> Function(List<FaceCapture> captures) submit;
  final bool preview;
  final VoidCallback onSubmitted;
  final VoidCallback onDone;

  const EnrollmentReviewScreen({
    super.key,
    required this.member,
    required this.factory,
    required this.organization,
    required this.captures,
    required this.verify,
    required this.submit,
    required this.preview,
    required this.onSubmitted,
    required this.onDone,
  });

  @override
  State<EnrollmentReviewScreen> createState() => _EnrollmentReviewScreenState();
}

class _EnrollmentReviewScreenState extends State<EnrollmentReviewScreen> {
  Eligibility? _data;
  String? _error;
  String? _failure;
  bool _blocked = false;
  bool _busy = false;

  bool get _complete => widget.captures.length == FaceAngle.values.length;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    // Decoded face photos must not linger in the image cache.
    for (final c in widget.captures) {
      MemoryImage(c.photo).evict();
    }
    super.dispose();
  }

  Future<void> _load() async {
    setState(() => _error = null);
    try {
      final data = await widget.verify();
      if (mounted) setState(() => _data = data);
    } on RosterException catch (e) {
      if (mounted) setState(() => _error = enrollmentProblem(e));
    } catch (_) {
      if (mounted) setState(() => _error = 'Something went wrong. Try again.');
    }
  }

  Future<bool> _ask(String title, String text, String yes) async =>
      await showDialog<bool>(
        context: context,
        builder: (context) => AlertDialog(
          title: Text(title),
          content: Text(text),
          actions: [
            TextButton(onPressed: () => Navigator.pop(context, false), child: const Text('Cancel')),
            TextButton(onPressed: () => Navigator.pop(context, true), child: Text(yes)),
          ],
        ),
      ) ??
      false;

  Future<void> _submit() async {
    if (_busy) return;
    final yes = await _ask('Submit enrollment?', 'For ${widget.member.name} (${widget.member.code}).', 'Submit');
    if (!yes || !mounted || _busy) return;
    setState(() {
      _busy = true;
      _failure = null;
    });
    try {
      await widget.submit(widget.captures);
      if (mounted) widget.onSubmitted();
      return;
    } on RosterException catch (e) {
      _failure = switch (e.status) {
        0 =>
          'Unable to connect to the enrollment service. Nothing was confirmed; submitting again will not create '
              'a second enrollment.',
        _ => enrollmentProblem(e),
      };
      _blocked = const [401, 403, 423].contains(e.status);
    } catch (_) {
      _failure = 'Something went wrong. Nothing was confirmed.';
    }
    if (mounted) setState(() => _busy = false);
  }

  Future<void> _retake(FaceAngle angle) async {
    if (angle == FaceAngle.front &&
        !await _ask('Retake the front view?', 'This also discards the left and right captures.', 'Retake')) {
      return;
    }
    if (mounted) Navigator.of(context).pop(angle);
  }

  void _view(int i) {
    final capture = widget.captures[i];
    final label = FaceAngle.values[i].label;
    showDialog<void>(
      context: context,
      builder: (context) => Dialog.fullscreen(
        backgroundColor: FacePointColors.navy,
        child: Scaffold(
          backgroundColor: FacePointColors.navy,
          appBar: AppBar(
            backgroundColor: FacePointColors.navy,
            foregroundColor: Colors.white,
            leading: IconButton(
              tooltip: 'Close',
              icon: const Icon(Icons.close),
              onPressed: () => Navigator.pop(context),
            ),
            title: Text('$label · ${clockText(capture.takenAt)}'),
          ),
          body: InteractiveViewer(child: Center(child: _photo(capture, '$label photo'))),
        ),
      ),
    );
  }

  Widget _photo(FaceCapture capture, String label) => Image.memory(
    capture.photo,
    fit: BoxFit.contain,
    semanticLabel: label,
    errorBuilder: (_, _, _) => const Icon(Icons.broken_image),
  );

  @override
  Widget build(BuildContext context) {
    final data = _data;
    return PopScope(
      canPop: !_busy,
      child: SetupScaffold(
        title: 'Review Enrollment',
        subtitle: 'Verify the captured information before submitting.',
        children: [
          if (widget.preview) const SetupNote('Preview sample: nothing is sent to a server.', FacePointColors.warning),
          const EnrollmentStages(current: 5),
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
                  TextButton(onPressed: () => Navigator.of(context).maybePop(), child: const Text('Back to captures')),
                  TextButton(onPressed: widget.onDone, child: const Text('Go to kiosk')),
                ]
              : const [
                  SizedBox(height: 40),
                  Center(child: CircularProgressIndicator()),
                  SizedBox(height: 14),
                  Text('Checking this employee…', textAlign: TextAlign.center),
                ],
        ],
      ),
    );
  }

  List<Widget> _content(Eligibility data) {
    final member = widget.member;
    return [
      Entrance(
        child: SetupCard(
          icon: Icons.badge_outlined,
          title: 'Employee',
          children: [
            SetupRow('Name', member.name),
            SetupRow('Employee code', member.code),
            SetupRow('Department', data.department),
            SetupRow('Designation', data.designation),
            SetupRow('Organization', widget.organization),
            SetupRow('Factory', widget.factory),
            SetupRow('Enrollment type', data.enrolled ? 'Re-enrollment: replaces the face on file' : 'New enrollment'),
          ],
        ),
      ),
      for (final (i, capture) in widget.captures.indexed)
        Entrance(
          index: i + 1,
          child: SetupCard(
            icon: FaceAngle.values[i].icon,
            title: FaceAngle.values[i].label,
            children: [
              Semantics(
                button: true,
                label: 'View ${FaceAngle.values[i].label}',
                child: InkWell(
                  onTap: _busy ? null : () => _view(i),
                  child: SizedBox(height: 140, child: _photo(capture, '${FaceAngle.values[i].label} photo')),
                ),
              ),
              SetupRow('Taken', clockText(capture.takenAt)),
              const SetupRow('On this device', 'Face checks passed'),
              const SetupRow('Server', 'Not sent yet'),
              TextButton(
                onPressed: _busy ? null : () => _retake(FaceAngle.values[i]),
                child: Text('Retake ${FaceAngle.values[i].label}'),
              ),
            ],
          ),
        ),
      SetupCard(
        icon: Icons.checklist,
        title: 'Requirements',
        children: [
          const CheckRow('Identity confirmed by you', CheckState.completed),
          const CheckRow('Employee eligible', CheckState.verified),
          const CheckRow('Consent agreed', CheckState.completed, note: 'Recorded on acceptance'),
          CheckRow('Three face captures', _complete ? CheckState.completed : CheckState.attention),
          const CheckRow('Image upload', CheckState.notApplicable, note: 'Photos are never sent'),
        ],
      ),
      const SetupCard(
        icon: Icons.privacy_tip_outlined,
        title: 'Privacy',
        children: [
          SetupHint(
            'Three face templates, not photos, are sent to your organization\'s server, stored encrypted '
            'and used by attendance terminals. The employee can ask the employer to delete them at any time.',
          ),
          SizedBox(height: 6),
          SetupHint('Face engine: on this device, prototype. Its accuracy has not been validated.'),
        ],
      ),
      if (!_complete) const SetupNote('Required face capture is missing.', FacePointColors.error),
      if (_failure != null) SetupNote(_failure!, FacePointColors.error),
      if (_busy) const SetupNote('Submitting enrollment…', FacePointColors.blue),
      PressScale(
        child: FilledButton(
          onPressed: _complete && !_busy && !_blocked ? _submit : null,
          child: _busy
              ? const SizedBox(width: 20, height: 20, child: CircularProgressIndicator(strokeWidth: 2.5))
              : const Text('Submit Enrollment'),
        ),
      ),
      TextButton(
        onPressed: _busy ? null : () => Navigator.of(context).maybePop(),
        child: const Text('Back to captures'),
      ),
      TextButton(onPressed: _busy ? null : widget.onDone, child: const Text('Go to kiosk')),
    ];
  }
}
