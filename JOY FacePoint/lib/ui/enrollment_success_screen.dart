import 'package:flutter/material.dart';

import '../core/services/enrollment_service.dart';
import '../core/services/roster_service.dart';
import 'motion.dart';
import 'onboarding_widgets.dart';
import 'theme.dart';

/// Screen 15, route `/enrollment-success`.
///
/// Success is shown only once the server says this employee has an active enrollment; its time is the
/// server's. The server issues no enrollment reference.
class EnrollmentSuccessScreen extends StatefulWidget {
  final StaffMember member;
  final String factory;
  final String organization;
  final String device;

  /// Asks the server about this employee. Throws [RosterException].
  final Future<Eligibility> Function() verify;
  final bool preview;
  final VoidCallback onHome;
  final VoidCallback onDone;

  const EnrollmentSuccessScreen({
    super.key,
    required this.member,
    required this.factory,
    required this.organization,
    required this.device,
    required this.verify,
    required this.preview,
    required this.onHome,
    required this.onDone,
  });

  @override
  State<EnrollmentSuccessScreen> createState() => _EnrollmentSuccessScreenState();
}

class _EnrollmentSuccessScreenState extends State<EnrollmentSuccessScreen> {
  Eligibility? _data;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() => _error = null);
    String? error;
    Eligibility? data;
    try {
      final answer = await widget.verify();
      if (answer.enrolled) {
        data = answer;
      } else {
        error =
            'We couldn\'t retrieve the enrollment confirmation. The server has no active enrollment for this '
            'employee.';
      }
    } on RosterException catch (e) {
      error = e.status == 0 ? 'Unable to retrieve the latest enrollment status.' : enrollmentProblem(e);
    } catch (_) {
      error = 'Something went wrong. Try again.';
    }
    if (mounted) {
      setState(() {
        _data = data;
        _error = error;
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final data = _data;
    return SetupScaffold(
      back: false,
      title: data == null ? 'Enrollment' : 'Enrollment Complete',
      subtitle: data == null
          ? 'Checking with the server before showing the result.'
          : 'Employee face enrollment has been successfully completed.',
      children: data != null
          ? _success(data)
          : _error != null
          ? [
              const Icon(Icons.help_outline, size: 40, color: FacePointColors.warning),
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
              TextButton(onPressed: widget.onHome, child: const Text('Back to Enrollment Home')),
              TextButton(onPressed: widget.onDone, child: const Text('Go to kiosk')),
            ]
          : const [
              SizedBox(height: 40),
              Center(child: CircularProgressIndicator()),
              SizedBox(height: 14),
              Text('Confirming enrollment status…', textAlign: TextAlign.center),
            ],
    );
  }

  List<Widget> _success(Eligibility data) {
    final at = data.consentAt?.toLocal();
    return [
      if (widget.preview) const SetupNote('Preview sample: nothing was submitted.', FacePointColors.warning),
      const SizedBox(height: 16),
      const Center(
        child: ResultBadge(color: FacePointColors.success, icon: Icons.check, drawCheck: true),
      ),
      const SizedBox(height: 18),
      Semantics(
        liveRegion: true,
        child: const Text(
          'Enrollment Successful!',
          textAlign: TextAlign.center,
          style: TextStyle(fontSize: 24, fontWeight: FontWeight.w800),
        ),
      ),
      const Text(
        'The employee\'s face enrollment has been successfully processed and recorded.',
        textAlign: TextAlign.center,
        style: TextStyle(color: FacePointColors.lightSecondaryText),
      ),
      const SizedBox(height: 16),
      Entrance(
        child: SetupCard(
          icon: Icons.badge_outlined,
          title: 'Employee',
          children: [
            SetupRow('Name', widget.member.name),
            SetupRow('Employee code', widget.member.code),
            SetupRow('Department', data.department),
            SetupRow('Designation', data.designation),
          ],
        ),
      ),
      Entrance(
        index: 1,
        child: SetupCard(
          icon: Icons.verified_outlined,
          title: 'Enrollment details',
          children: [
            const SetupRow('Status', 'Enrolled'),
            SetupRow('Completed', at == null ? null : '${dateText(at)}, ${clockText(at)}'),
            SetupRow('Organization', widget.organization),
            SetupRow('Factory', widget.factory),
            SetupRow('Device', widget.device),
            const SetupRow('Face engine', 'Prototype, accuracy not validated'),
          ],
        ),
      ),
      const Entrance(index: 2, child: EnrollmentStages(current: 6)),
      const Entrance(
        index: 3,
        child: SetupCard(
          icon: Icons.arrow_circle_right_outlined,
          title: 'What happens next?',
          children: [
            SetupHint(
              'The employee can record attendance on an authorized JOY FacePoint terminal once it has '
              'synced. Attendance follows your organization\'s policy.',
            ),
            SizedBox(height: 6),
            SetupHint(
              'Enrollment Home shows each employee\'s status. An authorized administrator can re-enroll '
              'someone later.',
            ),
          ],
        ),
      ),
      PressScale(
        child: FilledButton(onPressed: widget.onHome, child: const Text('Back to Enrollment Home')),
      ),
      const SizedBox(height: 8),
      OutlinedButton(onPressed: widget.onHome, child: const Text('Enroll Another Employee')),
      TextButton(onPressed: widget.onDone, child: const Text('Go to kiosk')),
    ];
  }
}
