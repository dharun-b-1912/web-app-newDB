import 'package:flutter/material.dart';

import '../core/models/terminal_models.dart';
import '../core/services/registration_service.dart';
import '../core/services/setup_service.dart';
import 'motion.dart';
import 'onboarding_widgets.dart';
import 'theme.dart';

/// Screen 07, route `/shift-policy-setup`.
///
/// A device never overrides an employee's roster or policy, so there is nothing
/// to select: this shows what JOY PeopleHR applies to the people at this site.
class ShiftPolicyScreen extends StatefulWidget {
  final Future<SetupData> Function() load;
  final bool preview;
  final Future<void> Function() onContinue;
  final VoidCallback onLater;

  const ShiftPolicyScreen({
    super.key,
    required this.load,
    required this.preview,
    required this.onContinue,
    required this.onLater,
  });

  @override
  State<ShiftPolicyScreen> createState() => _ShiftPolicyScreenState();
}

class _ShiftPolicyScreenState extends State<ShiftPolicyScreen> {
  SetupData? _data;
  RegistrationError? _error;
  String? _notice;
  bool _busy = false;
  bool _review = false;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() => _error = null);
    try {
      final data = await widget.load();
      if (mounted) setState(() => _data = data);
    } on RegistrationError catch (e) {
      if (mounted) setState(() => _error = e);
    } catch (_) {
      if (mounted) setState(() => _error = const RegistrationError(RegistrationFailure.server));
    }
  }

  Future<void> _confirm() async {
    if (_busy) return;
    setState(() {
      _busy = true;
      _notice = null;
    });
    try {
      final fresh = await widget.load();
      if (!mounted) return;
      final shown = _data!;
      if (!fresh.setup.sameAs(shown.setup) ||
          fresh.factory.confirmed.registration != shown.factory.confirmed.registration) {
        setState(() {
          _data = fresh;
          _notice = 'Shifts or policies changed on the server. Review them and confirm again.';
        });
      } else {
        await widget.onContinue();
      }
    } on RegistrationError catch (e) {
      if (mounted) setState(() => _notice = '${e.title}. ${e.help}');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final data = _data;
    return SetupScaffold(
      title: 'Shift & Policy Setup',
      subtitle: 'Review the attendance schedule and rules for this device.',
      children: data != null
          ? _content(data)
          : _error != null
              ? [
                  const SizedBox(height: 32),
                  const Icon(Icons.error_outline, size: 48, color: FacePointColors.error),
                  const SizedBox(height: 12),
                  const Text('Unable to load shifts and policies.',
                      textAlign: TextAlign.center, style: TextStyle(fontSize: 17, fontWeight: FontWeight.w800)),
                  const SizedBox(height: 6),
                  Text('${_error!.title}. ${_error!.help}',
                      textAlign: TextAlign.center, style: const TextStyle(color: FacePointColors.lightSecondaryText)),
                  const SizedBox(height: 18),
                  FilledButton(onPressed: _load, child: const Text('Retry')),
                  TextButton(onPressed: widget.onLater, child: const Text('Finish Later')),
                ]
              : const [
                  SizedBox(height: 48),
                  Center(child: CircularProgressIndicator()),
                  SizedBox(height: 14),
                  Text('Loading shifts and attendance policies…', textAlign: TextAlign.center),
                ],
    );
  }

  List<Widget> _content(SetupData data) {
    final registration = data.factory.confirmed.registration;
    final setup = data.setup;
    final shifts = setup.shifts;
    final policies = setup.policies;
    final mode = registration.assigned ? DeviceMode.assignedDevice : DeviceMode.factoryKiosk;
    return [
      if (widget.preview) const SetupNote('Preview sample: not real shifts or policies.', FacePointColors.warning),
      Entrance(
        child: SetupCard(
          icon: Icons.phonelink_setup,
          title: 'Device Configuration',
          children: [
            SetupRow('Device', registration.serialNumber),
            SetupRow('Organization', registration.organizationName),
            SetupRow('Factory', registration.workLocationName),
            SetupRow('Operating mode', mode.label),
          ],
        ),
      ),
      Entrance(
        index: 1,
        child: SetupCard(
          icon: Icons.schedule,
          title: 'Shifts Rostered Today',
          children: [
            if (shifts.isEmpty) const SetupHint('No shifts are rostered for this factory today.'),
            for (final shift in shifts) _ShiftTile(shift),
            SetupRow('Employees at this site', '${setup.staff}'),
            SetupRow('Timezone', setup.timezone),
            const SetupHint('Each employee follows their own roster in JOY PeopleHR. This device does not '
                'choose or change shifts.'),
          ],
        ),
      ),
      Entrance(
        index: 2,
        child: SetupCard(
          icon: Icons.policy_outlined,
          title: 'Attendance Policy',
          children: [
            if (policies.isEmpty)
              const SetupHint('No active attendance policy is available for this organization.'),
            for (final policy in policies) _PolicyView(policy),
            if (policies.isNotEmpty)
              const SetupHint('JOY PeopleHR decides which policy applies to each employee and does all '
                  'attendance and overtime calculations.'),
          ],
        ),
      ),
      const Entrance(
        index: 3,
        child: SetupCard(
          icon: Icons.tablet_android,
          title: 'Device Attendance Behavior',
          children: [
            SetupRow('Check-in', 'On'),
            SetupRow('Check-out', 'On'),
            SetupRow('Break start and end', 'Not available yet'),
            SetupHint('Fixed by the app. These cannot be changed here.'),
          ],
        ),
      ),
      Entrance(
        index: 4,
        child: SetupCard(
          icon: Icons.fact_check_outlined,
          title: 'Configuration Summary',
          children: [
            SetupRow('Shifts today', shifts.isEmpty ? 'None' : shifts.map((s) => s.name).join(', ')),
            SetupRow('Active policies', policies.isEmpty ? 'None' : policies.map((p) => p.name).join(', ')),
            if (_review)
              Entrance(
                child: Column(
                  children: [
                    SetupRow('Device', registration.serialNumber),
                    SetupRow('Factory', registration.workLocationName),
                    const SetupRow('Attendance gate', 'Not used'),
                    SetupRow('Timezone', setup.timezone),
                    const SetupRow('Configuration status', 'Managed in JOY PeopleHR'),
                  ],
                ),
              ),
            TextButton(
              onPressed: () => setState(() => _review = !_review),
              child: Text(_review ? 'Hide Details' : 'Review Details'),
            ),
          ],
        ),
      ),
      if (_notice != null) SetupNote(_notice!, FacePointColors.error),
      const SizedBox(height: 4),
      PressScale(
        child: FilledButton(
          onPressed: _busy ? null : _confirm,
          child: _busy
              ? const SizedBox(width: 20, height: 20, child: CircularProgressIndicator(strokeWidth: 2.5))
              : const Text('Confirm & Continue'),
        ),
      ),
      TextButton(onPressed: _busy ? null : widget.onLater, child: const Text('Finish Later')),
    ];
  }
}

class _ShiftTile extends StatelessWidget {
  final ShiftToday shift;
  const _ShiftTile(this.shift);

  @override
  Widget build(BuildContext context) => Container(
        margin: const EdgeInsets.only(bottom: 10),
        padding: const EdgeInsets.all(12),
        decoration: BoxDecoration(color: FacePointColors.lightBackground, borderRadius: BorderRadius.circular(14)),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(shift.name, style: const TextStyle(fontWeight: FontWeight.w800)),
            if (shift.timing.isNotEmpty) Text(shift.timing),
            const SizedBox(height: 4),
            Wrap(
              spacing: 12,
              children: [
                SetupHint('${shift.employees} ${shift.employees == 1 ? 'employee' : 'employees'}'),
                if (isOvernight(shift.timing))
                  const Text('Overnight',
                      style: TextStyle(color: FacePointColors.deepEmerald, fontSize: 12.5, fontWeight: FontWeight.w700)),
              ],
            ),
          ],
        ),
      );
}

class _PolicyView extends StatelessWidget {
  final Policy policy;
  const _PolicyView(this.policy);

  static const _titles = {
    'general_rules': 'General',
    'check_in_rules': 'Check-in and late arrival',
    'check_out_rules': 'Check-out and early departure',
    'break_rules': 'Break rules',
    'overtime_rules': 'Overtime',
    'missing_punch_rules': 'Missing punches',
  };

  static String _words(String key) {
    final text = key.replaceAll('_', ' ');
    return text.isEmpty ? text : text[0].toUpperCase() + text.substring(1);
  }

  static String _value(String value) => switch (value) {
        'true' => 'Yes',
        'false' => 'No',
        _ => value.contains('_') ? _words(value.toLowerCase()) : value,
      };

  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.only(bottom: 10),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(policy.name, style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 15)),
            if (policy.description != null) SetupHint(policy.description!),
            if (policy.effectiveFrom != null) SetupRow('Effective from', policy.effectiveFrom),
            if (policy.appliesTo != null) SetupRow('Applies to', _value(policy.appliesTo!.toLowerCase())),
            for (final group in policy.rules.entries) ...[
              Padding(
                padding: const EdgeInsets.only(top: 8, bottom: 2),
                child: Text(_titles[group.key] ?? _words(group.key),
                    style: const TextStyle(color: FacePointColors.deepEmerald, fontWeight: FontWeight.w700, fontSize: 13)),
              ),
              for (final rule in group.value.entries) SetupRow(_words(rule.key), _value(rule.value)),
            ],
          ],
        ),
      );
}
