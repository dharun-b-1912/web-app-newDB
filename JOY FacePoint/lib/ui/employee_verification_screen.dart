import 'package:flutter/material.dart';

import '../core/services/enrollment_service.dart';
import '../core/services/roster_service.dart';
import '../enrollment_screen.dart' show consentNotice;
import 'motion.dart';
import 'onboarding_widgets.dart';
import 'theme.dart';

/// Screen 10, route `/employee-verification`. No camera and nothing biometric here.
///
/// Identity is the administrator's own check: the server has no way to record it,
/// and consent is recorded by the server only together with the enrollment.
class EmployeeVerificationScreen extends StatefulWidget {
  final StaffMember member;
  final String factory;

  /// Asks the server about this employee. Throws [RosterException].
  final Future<Eligibility> Function() verify;
  final bool preview;
  final VoidCallback onContinue;
  final VoidCallback onDone;

  const EmployeeVerificationScreen({
    super.key,
    required this.member,
    required this.factory,
    required this.verify,
    required this.preview,
    required this.onContinue,
    required this.onDone,
  });

  @override
  State<EmployeeVerificationScreen> createState() => _EmployeeVerificationScreenState();
}

class _EmployeeVerificationScreenState extends State<EmployeeVerificationScreen> {
  Eligibility? _data;
  String? _error;
  String? _notice;
  bool _confirmed = false;
  bool _busy = false;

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

  Future<void> _continue() async {
    if (_busy) return;
    setState(() {
      _busy = true;
      _notice = null;
    });
    final shown = _data!;
    final fresh = await _ask();
    if (!mounted) return;
    setState(() {
      _busy = false;
      _data = fresh;
      if (fresh == null) {
        _confirmed = false;
      } else if (fresh.enrolled != shown.enrolled) {
        _confirmed = false;
        _notice = 'The enrollment status changed on the server. Review it and confirm again.';
      }
    });
    if (fresh != null && fresh.enrolled == shown.enrolled) widget.onContinue();
  }

  @override
  Widget build(BuildContext context) {
    final data = _data;
    return SetupScaffold(
      title: 'Verify Employee',
      subtitle: "Confirm the employee's identity before face enrollment.",
      children: [
        if (widget.preview) const SetupNote('Preview sample: not a real employee.', FacePointColors.warning),
        const _Stages(),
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
                TextButton(onPressed: () => Navigator.of(context).maybePop(), child: const Text('Change Employee')),
                TextButton(onPressed: widget.onDone, child: const Text('Go to kiosk')),
              ]
            : const [
                SizedBox(height: 40),
                Center(child: CircularProgressIndicator()),
                SizedBox(height: 14),
                Text('Retrieving employee information…', textAlign: TextAlign.center),
              ],
      ],
    );
  }

  List<Widget> _content(Eligibility data) {
    final member = widget.member;
    final checked = data.checkedAt.toLocal();
    final consentAt = data.consentAt?.toLocal();
    final status = data.employmentStatus;
    return [
      Entrance(
        child: SetupCard(
          icon: Icons.badge_outlined,
          title: 'Selected Employee',
          children: [
            Center(
              child: CircleAvatar(
                radius: 34,
                backgroundColor: FacePointColors.background,
                foregroundColor: FacePointColors.blue,
                child: Text(initialsOf(member.name), style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w800)),
              ),
            ),
            const SizedBox(height: 8),
            Text(
              member.name,
              textAlign: TextAlign.center,
              style: const TextStyle(fontSize: 19, fontWeight: FontWeight.w800),
            ),
            const SizedBox(height: 8),
            SetupRow('Employee code', member.code),
            SetupRow('Department', data.department),
            SetupRow('Designation', data.designation),
            SetupRow(
              'Employment status',
              status == null ? null : status[0].toUpperCase() + status.substring(1).toLowerCase(),
            ),
            SetupRow('Factory', widget.factory),
          ],
        ),
      ),
      Entrance(
        index: 1,
        child: SetupCard(
          icon: Icons.face_outlined,
          title: 'Current Enrollment Status',
          children: [
            Text(
              data.enrolled
                  ? 'This employee already has an active face enrollment. Continuing replaces the current face '
                        'template.'
                  : 'This employee does not currently have an active face enrollment.',
            ),
          ],
        ),
      ),
      Entrance(
        index: 2,
        child: SetupCard(
          icon: Icons.how_to_reg_outlined,
          title: 'Identity Confirmation',
          children: [
            const SetupHint(
              'Confirm that the selected employee is physically present and is the person being '
              'enrolled. Check their company ID against the details above.',
            ),
            CheckboxListTile(
              contentPadding: EdgeInsets.zero,
              controlAffinity: ListTileControlAffinity.leading,
              value: _confirmed,
              onChanged: _busy ? null : (v) => setState(() => _confirmed = v ?? false),
              title: const Text(
                "I have checked the employee's identity and confirmed that this is the correct employee.",
                style: TextStyle(fontSize: 13.5),
              ),
            ),
            const SetupHint('This is your confirmation. The server does not record it.'),
          ],
        ),
      ),
      Entrance(
        index: 3,
        child: SetupCard(
          icon: Icons.privacy_tip_outlined,
          title: 'Biometric Consent',
          children: [
            SetupRow('Status', consentAt == null ? 'Not recorded yet' : 'Recorded'),
            if (consentAt != null) SetupRow('Recorded on', dateText(consentAt)),
            SetupHint(
              consentAt == null
                  ? 'The employee agrees during face capture. The server records it together with the enrollment, '
                        'and refuses to enroll without it.'
                  : 'The employee is asked to agree again when the face is captured.',
            ),
            TextButton(onPressed: _reviewConsent, child: const Text('Review Consent')),
          ],
        ),
      ),
      Entrance(
        index: 4,
        child: SetupCard(
          icon: Icons.checklist,
          title: 'Verification Checklist',
          children: [
            const CheckRow('Employee record retrieved', CheckState.verified),
            const CheckRow('Belongs to this organization', CheckState.verified),
            const CheckRow('Eligible for this factory', CheckState.verified),
            const CheckRow('Employment status permits enrollment', CheckState.verified),
            const CheckRow('Enrollment status checked', CheckState.verified),
            CheckRow('Identity confirmed by you', _confirmed ? CheckState.completed : CheckState.pending),
            const CheckRow('Biometric consent', CheckState.attention, note: 'At face capture'),
          ],
        ),
      ),
      if (_confirmed)
        Entrance(
          child: SetupCard(
            icon: Icons.verified_outlined,
            title: 'Employee Verification Complete',
            children: [
              const Center(
                child: ResultBadge(color: FacePointColors.success, icon: Icons.check, drawCheck: true),
              ),
              const SizedBox(height: 10),
              SetupRow('Employee', '${member.name} (${member.code})'),
              const SetupRow('Method', 'Administrator confirmation'),
              const SetupRow('Eligibility', 'Eligible for enrollment'),
              SetupRow('Server checked at', '${dateText(checked)}, ${clockText(checked)}'),
              const SetupHint('No face has been captured or matched yet.'),
            ],
          ),
        ),
      if (_notice != null) SetupNote(_notice!, FacePointColors.error),
      PressScale(
        child: FilledButton(
          onPressed: _confirmed && !_busy ? _continue : null,
          child: _busy
              ? const SizedBox(width: 20, height: 20, child: CircularProgressIndicator(strokeWidth: 2.5))
              : const Text('Continue to Enrollment Preparation', textAlign: TextAlign.center),
        ),
      ),
      TextButton(
        onPressed: _busy ? null : () => Navigator.of(context).maybePop(),
        child: const Text('Change Employee'),
      ),
    ];
  }

  void _reviewConsent() => showModalBottomSheet<void>(
    context: context,
    showDragHandle: true,
    builder: (context) => SafeArea(
      child: SingleChildScrollView(
        padding: const EdgeInsets.fromLTRB(24, 0, 24, 16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            const Text('Consent notice', style: TextStyle(fontSize: 18, fontWeight: FontWeight.w800)),
            const SizedBox(height: 10),
            const Text(consentNotice),
            const SizedBox(height: 10),
            const SetupHint('Read this to the employee. They agree when their face is captured.'),
            TextButton(onPressed: () => Navigator.pop(context), child: const Text('Close')),
          ],
        ),
      ),
    ),
  );
}

/// Where the administrator is in enrolling one person.
class _Stages extends StatelessWidget {
  const _Stages();

  @override
  Widget build(BuildContext context) => const SetupCard(
    icon: Icons.timeline,
    title: 'Enrollment steps',
    children: [
      CheckRow('1. Employee selection', CheckState.completed),
      CheckRow('2. Identity verification', CheckState.pending, note: 'Current'),
      CheckRow('3. Enrollment preparation', CheckState.pending),
      CheckRow('4. Face capture', CheckState.pending),
    ],
  );
}
