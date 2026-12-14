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
      setState(() => e.kind == RegistrationFailure.rejected
          ? (_shown = null, _error = e)
          : _notice = '${e.title}. ${e.help}');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final shown = _shown;
    return Scaffold(
      backgroundColor: FacePointColors.background,
      body: Column(
        children: [
          Container(
            width: double.infinity,
            padding: const EdgeInsets.only(bottom: 14),
            color: FacePointColors.navy,
            child: const SafeArea(bottom: false, child: OnboardingHeader(step: 4)),
          ),
          Expanded(
            child: SafeArea(
              top: false,
              child: Center(
                child: ConstrainedBox(
                  constraints: const BoxConstraints(maxWidth: 560),
                  child: SingleChildScrollView(
                    padding: const EdgeInsets.all(16),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        const Text('Factory Setup',
                            style:
                                TextStyle(fontSize: 24, fontWeight: FontWeight.w800, color: FacePointColors.text)),
                        const SizedBox(height: 4),
                        const Text('Connect this device to your factory location.',
                            style: TextStyle(color: FacePointColors.textMuted)),
                        const SizedBox(height: 14),
                        if (shown != null)
                          ..._content(shown)
                        else if (_error != null)
                          ..._problem(_error!)
                        else ...const [
                          SizedBox(height: 48),
                          Center(child: CircularProgressIndicator()),
                          SizedBox(height: 14),
                          Text('Loading the assigned factory location…', textAlign: TextAlign.center),
                        ],
                      ],
                    ),
                  ),
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }

  List<Widget> _problem(RegistrationError error) => [
        const SizedBox(height: 32),
        const Icon(Icons.error_outline, size: 48, color: FacePointColors.error),
        const SizedBox(height: 12),
        const Text('Unable to load the factory location.',
            textAlign: TextAlign.center, style: TextStyle(fontSize: 17, fontWeight: FontWeight.w800)),
        const SizedBox(height: 6),
        Text('${error.title}. ${error.help}',
            textAlign: TextAlign.center, style: const TextStyle(color: FacePointColors.textMuted)),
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
      if (widget.preview) const _Note('Preview sample: not a real factory.', FacePointColors.warning),
      if (offline)
        const _Note('Offline: showing the details the server sent last.', FacePointColors.warning),
      Entrance(
        child: _Card(
          icon: Icons.phonelink_setup,
          title: 'Device: ${registration.serialNumber}',
          children: const [],
        ),
      ),
      Entrance(
        index: 1,
        child: _Card(
          icon: Icons.factory_outlined,
          title: 'Assigned Factory Location',
          children: [
            Row(
              children: [
                const Icon(Icons.check_circle, color: FacePointColors.blue),
                const SizedBox(width: 10),
                Expanded(
                  child: Text(registration.workLocationName,
                      style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700)),
                ),
              ],
            ),
            const SizedBox(height: 8),
            const _Hint('Set when this device was provisioned. To move the device, ask your administrator to '
                'provision it again.'),
          ],
        ),
      ),
      Entrance(
        index: 2,
        child: _Card(
          icon: Icons.apartment,
          title: 'Factory Details',
          children: [
            _Row('Site code', site.code),
            _Row('Type', site.type),
            _Row('Address', site.address),
            _Row('City', site.city),
            _Row('State', site.state),
            _Row('Postal code', site.postalCode),
            _Row('Country', site.country),
            _Row('Status', site.active == null ? null : (inactive ? 'Inactive' : 'Active')),
          ],
        ),
      ),
      const Entrance(
        index: 3,
        child: _Card(
          icon: Icons.door_front_door_outlined,
          title: 'Attendance Gate',
          children: [_Hint('Gates are not set up separately. This device records attendance for the whole location.')],
        ),
      ),
      Entrance(
        index: 4,
        child: _Card(
          icon: Icons.location_on_outlined,
          title: 'Location Verification',
          children: [
            _Row('Coordinates', coordinates),
            _Row('Geofence radius', radius == null ? null : '${radius.round()} m'),
            const _Row('This device\'s GPS', 'Not checked'),
            const _Hint('Choosing a factory does not prove the device is there. The geofence is managed in '
                'JOY PeopleHR and is not changed here.'),
          ],
        ),
      ),
      Entrance(
        index: 5,
        child: _Card(
          icon: Icons.assignment_turned_in_outlined,
          title: 'Device Assignment',
          children: [
            _Row('Device', registration.serialNumber),
            _Row('Organization', registration.organizationName),
            _Row('Operating mode', mode.label),
            _Row('Factory', registration.workLocationName),
            const _Row('Attendance gate', 'Not used'),
            _Row('Assignment status', status),
          ],
        ),
      ),
      if (inactive) const _Note('This factory is currently inactive and cannot be assigned.', FacePointColors.error),
      if (_notice != null) _Note(_notice!, FacePointColors.error),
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

class _Card extends StatelessWidget {
  final IconData icon;
  final String title;
  final List<Widget> children;
  const _Card({required this.icon, required this.title, required this.children});

  @override
  Widget build(BuildContext context) => Card(
        margin: const EdgeInsets.only(bottom: 12),
        color: Colors.white,
        elevation: 1,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(18)),
        child: Padding(
          padding: const EdgeInsets.all(16),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Row(
                children: [
                  Icon(icon, size: 20, color: FacePointColors.blue),
                  const SizedBox(width: 10),
                  Expanded(
                    child: Text(title,
                        style: const TextStyle(fontWeight: FontWeight.w800, color: FacePointColors.text)),
                  ),
                ],
              ),
              if (children.isNotEmpty) const SizedBox(height: 10),
              ...children,
            ],
          ),
        ),
      );
}

class _Row extends StatelessWidget {
  final String label;
  final String? value;
  const _Row(this.label, this.value);

  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.symmetric(vertical: 4),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Expanded(child: Text(label, style: const TextStyle(color: FacePointColors.textMuted, fontSize: 13))),
            const SizedBox(width: 10),
            Expanded(
              child: Text((value ?? '').isEmpty ? 'Not available' : value!,
                  textAlign: TextAlign.right,
                  style: const TextStyle(color: FacePointColors.text, fontSize: 13, fontWeight: FontWeight.w600)),
            ),
          ],
        ),
      );
}

class _Hint extends StatelessWidget {
  final String text;
  const _Hint(this.text);

  @override
  Widget build(BuildContext context) =>
      Text(text, style: const TextStyle(color: FacePointColors.textMuted, fontSize: 12.5, height: 1.4));
}

class _Note extends StatelessWidget {
  final String text;
  final Color color;
  const _Note(this.text, this.color);

  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.only(bottom: 10),
        child: Semantics(
          liveRegion: true,
          child: Text(text,
              textAlign: TextAlign.center,
              style: TextStyle(color: Color.alphaBlend(color.withValues(alpha: 0.85), Colors.black))),
        ),
      );
}
