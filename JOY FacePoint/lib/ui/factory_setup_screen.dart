import 'package:flutter/material.dart';

import '../core/models/terminal_models.dart';
import '../core/services/registration_service.dart';
import 'motion.dart';
import 'onboarding_widgets.dart';
import 'theme.dart';

/// Screen 06, route `/factory-setup`.
///
/// The server assigns a terminal to its work location when it is provisioned, and
/// offers no way to change that or to list others, so this reviews and confirms it.
class FactorySetupScreen extends StatefulWidget {
  final Future<FactoryAssignment> Function() load;
  final bool preview;
  final Future<void> Function() onContinue;
  final VoidCallback onLater;

  const FactorySetupScreen({
    super.key,
    required this.load,
    required this.preview,
    required this.onContinue,
    required this.onLater,
  });

  @override
  State<FactorySetupScreen> createState() => _FactorySetupScreenState();
}

class _FactorySetupScreenState extends State<FactorySetupScreen> {
  FactoryAssignment? _shown;
  RegistrationError? _error;
  String? _notice;
  bool _busy = false;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() => _error = null);
    try {
      final assignment = await widget.load();
      if (mounted) setState(() => _shown = assignment);
    } on RegistrationError catch (e) {
      if (mounted) setState(() => _error = e);
    } catch (_) {
      if (mounted) setState(() => _error = const RegistrationError(RegistrationFailure.server));
    }
  }

  /// Asks the server again, so a stale screen or a cached answer is never confirmed.
  Future<void> _confirm() async {
    if (_busy) return;
    setState(() {
      _busy = true;
      _notice = null;
    });
    try {
      final fresh = await widget.load();
      if (!mounted) return;
      final shown = _shown!;
      if (fresh.confirmed.offline) {
        setState(() {
          _shown = fresh;
          _notice = 'Connect to the internet to confirm the assignment.';
        });
      } else if (fresh.confirmed.registration != shown.confirmed.registration || fresh.location != shown.location) {
        setState(() {
          _shown = fresh;
          _notice = 'The assignment changed on the server. Review it and confirm again.';
        });
      } else {
        await widget.onContinue();
      }
    } on RegistrationError catch (e) {
      if (!mounted) return;
      // A refused key is no longer a device that can be set up.
      setState(
        () => e.kind == RegistrationFailure.rejected ? (_shown = null, _error = e) : _notice = '${e.title}. ${e.help}',
      );
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final shown = _shown;
    return SetupScaffold(
      step: 4,
      title: 'Factory Setup',
      subtitle: 'Connect this device to your factory location.',
      children: shown != null
          ? _content(shown)
          : _error != null
          ? _problem(_error!)
          : const [
              SizedBox(height: 48),
              Center(child: CircularProgressIndicator()),
              SizedBox(height: 14),
              Text('Loading the assigned factory location…', textAlign: TextAlign.center),
            ],
    );
  }

  List<Widget> _problem(RegistrationError error) => [
    const SizedBox(height: 32),
    const Icon(Icons.error_outline, size: 48, color: FacePointColors.error),
    const SizedBox(height: 12),
    const Text(
      'Unable to load the factory location.',
      textAlign: TextAlign.center,
      style: TextStyle(fontSize: 17, fontWeight: FontWeight.w800),
    ),
    const SizedBox(height: 6),
    Text(
      '${error.title}. ${error.help}',
      textAlign: TextAlign.center,
      style: const TextStyle(color: FacePointColors.lightSecondaryText),
    ),
    const SizedBox(height: 18),
    FilledButton(onPressed: _load, child: const Text('Retry')),
    TextButton(onPressed: widget.onLater, child: const Text('Finish Later')),
  ];

  List<Widget> _content(FactoryAssignment assignment) {
    final registration = assignment.confirmed.registration;
    final offline = assignment.confirmed.offline;
    final site = assignment.location;
    final inactive = site.active == false;
    final latitude = site.latitude, longitude = site.longitude;
    final coordinates = latitude == null || longitude == null ? null : '$latitude, $longitude';
    final radius = site.radiusMeters;
    final mode = registration.assigned ? DeviceMode.assignedDevice : DeviceMode.factoryKiosk;
    final status = offline ? 'Confirmed when last checked' : 'Confirmed';

    return [
      if (widget.preview) const SetupNote('Preview sample: not a real factory.', FacePointColors.warning),
      if (offline) const SetupNote('Offline: showing the details the server sent last.', FacePointColors.warning),
      Entrance(
        child: SetupCard(
          icon: Icons.phonelink_setup,
          title: 'Device: ${registration.serialNumber}',
          children: const [],
        ),
      ),
      Entrance(
        index: 1,
        child: SetupCard(
          icon: Icons.factory_outlined,
          title: 'Assigned Factory Location',
          children: [
            Row(
              children: [
                const Icon(Icons.check_circle, color: FacePointColors.deepEmerald),
                const SizedBox(width: 10),
                Expanded(
                  child: Text(
                    registration.workLocationName,
                    style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700),
                  ),
                ),
              ],
            ),
            const SizedBox(height: 8),
            const SetupHint(
              'Set when this device was provisioned. To move the device, ask your administrator to '
              'provision it again.',
            ),
          ],
        ),
      ),
      Entrance(
        index: 2,
        child: SetupCard(
          icon: Icons.apartment,
          title: 'Factory Details',
          children: [
            SetupRow('Site code', site.code),
            SetupRow('Type', site.type),
            SetupRow('Address', site.address),
            SetupRow('City', site.city),
            SetupRow('State', site.state),
            SetupRow('Postal code', site.postalCode),
            SetupRow('Country', site.country),
            SetupRow('Status', site.active == null ? null : (inactive ? 'Inactive' : 'Active')),
          ],
        ),
      ),
      const Entrance(
        index: 3,
        child: SetupCard(
          icon: Icons.door_front_door_outlined,
          title: 'Attendance Gate',
          children: [
            SetupHint('Gates are not set up separately. This device records attendance for the whole location.'),
          ],
        ),
      ),
      Entrance(
        index: 4,
        child: SetupCard(
          icon: Icons.location_on_outlined,
          title: 'Location Verification',
          children: [
            SetupRow('Coordinates', coordinates),
            SetupRow('Geofence radius', radius == null ? null : '${radius.round()} m'),
            const SetupRow('This device\'s GPS', 'Not checked'),
            const SetupHint(
              'Choosing a factory does not prove the device is there. The geofence is managed in '
              'JOY PeopleHR and is not changed here.',
            ),
          ],
        ),
      ),
      Entrance(
        index: 5,
        child: SetupCard(
          icon: Icons.assignment_turned_in_outlined,
          title: 'Device Assignment',
          children: [
            SetupRow('Device', registration.serialNumber),
            SetupRow('Organization', registration.organizationName),
            SetupRow('Operating mode', mode.label),
            SetupRow('Factory', registration.workLocationName),
            const SetupRow('Attendance gate', 'Not used'),
            SetupRow('Assignment status', status),
          ],
        ),
      ),
      if (inactive)
        const SetupNote('This factory is currently inactive and cannot be assigned.', FacePointColors.error),
      if (_notice != null) SetupNote(_notice!, FacePointColors.error),
      const SizedBox(height: 4),
      PressScale(
        child: FilledButton(
          onPressed: inactive || _busy ? null : _confirm,
          child: _busy
              ? const SizedBox(width: 20, height: 20, child: CircularProgressIndicator(strokeWidth: 2.5))
              : const Text('Confirm & Continue'),
        ),
      ),
      TextButton(onPressed: _busy ? null : widget.onLater, child: const Text('Finish Later')),
    ];
  }
}
