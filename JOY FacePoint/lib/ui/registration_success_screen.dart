import 'package:flutter/material.dart';

import '../core/models/terminal_models.dart';
import '../core/services/registration_service.dart';
import 'brand.dart';
import 'motion.dart';
import 'onboarding_widgets.dart';
import 'theme.dart';

/// Screen 05, route `/device-registration-success`. Shows only what the server confirmed.
class RegistrationSuccessScreen extends StatefulWidget {
  /// The answer registration just received; null means ask again.
  final Confirmed? known;

  /// Reads the existing registration. Never registers.
  final Future<Confirmed> Function() status;
  final bool preview;
  final Future<void> Function() onContinue;
  final VoidCallback onBackToSetup;

  const RegistrationSuccessScreen({
    super.key,
    required this.known,
    required this.status,
    required this.preview,
    required this.onContinue,
    required this.onBackToSetup,
  });

  @override
  State<RegistrationSuccessScreen> createState() => _RegistrationSuccessScreenState();
}

class _RegistrationSuccessScreenState extends State<RegistrationSuccessScreen> {
  Confirmed? _confirmed;
  RegistrationError? _error;
  bool _leaving = false;

  @override
  void initState() {
    super.initState();
    _confirmed = widget.known;
    if (_confirmed == null) _load();
  }

  Future<void> _load() async {
    setState(() => _error = null);
    try {
      final confirmed = await widget.status();
      if (mounted) setState(() => _confirmed = confirmed);
    } on RegistrationError catch (e) {
      if (mounted) setState(() => _error = e);
    } catch (_) {
      if (mounted) setState(() => _error = const RegistrationError(RegistrationFailure.server));
    }
  }

  Future<void> _continue() async {
    if (_leaving) return;
    _leaving = true;
    try {
      await widget.onContinue();
    } finally {
      _leaving = false;
    }
  }

  @override
  Widget build(BuildContext context) => KioskScaffold(
        body: Stack(
          fit: StackFit.expand,
          children: [
            const FactoryBackdrop(lamps: false, child: SizedBox.expand()),
            SafeArea(
              child: Center(
                child: ConstrainedBox(
                  constraints: const BoxConstraints(maxWidth: 520),
                  child: Column(
                    children: [
                      const OnboardingHeader(step: 3, label: 'DEVICE SETUP', back: false),
                      Expanded(
                        child: SingleChildScrollView(
                          padding: const EdgeInsets.fromLTRB(18, 18, 18, 18),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.stretch,
                            children: _confirmed != null
                                ? _success(_confirmed!)
                                : _error != null
                                    ? _problem(_error!)
                                    : const [
                                        SizedBox(height: 80),
                                        Center(child: CircularProgressIndicator(color: FacePointColors.aiCyan)),
                                        SizedBox(height: 16),
                                        Text('Checking registration with the server…',
                                            textAlign: TextAlign.center, style: TextStyle(color: Colors.white)),
                                      ],
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            ),
          ],
        ),
      );

  List<Widget> _problem(RegistrationError error) {
    // Only a fresh registration can fix these two.
    final redo = error.kind == RegistrationFailure.rejected || error.kind == RegistrationFailure.notRegistered;
    final title = switch (error.kind) {
      RegistrationFailure.rejected => 'This device is not authorized',
      RegistrationFailure.notRegistered => error.title,
      _ => 'We couldn\'t retrieve your device registration details.',
    };
    final detail = switch (error.kind) {
      RegistrationFailure.rejected =>
        'The server refused this device\'s key: it may be revoked, suspended or expired. Setup cannot continue.',
      RegistrationFailure.notRegistered => error.help,
      _ => '${error.title}. ${error.help}',
    };
    return [
      const SizedBox(height: 24),
      const Center(child: ResultBadge(color: FacePointColors.error, icon: Icons.error_outline)),
      const SizedBox(height: 16),
      Text(title,
          textAlign: TextAlign.center,
          style: const TextStyle(color: Colors.white, fontSize: 19, fontWeight: FontWeight.w800)),
      const SizedBox(height: 8),
      Text(detail, textAlign: TextAlign.center, style: const TextStyle(color: FacePointColors.darkSecondaryText)),
      const SizedBox(height: 20),
      FilledButton(
        onPressed: redo ? widget.onBackToSetup : _load,
        child: Text(redo ? 'Back to setup' : 'Retry'),
      ),
    ];
  }

  List<Widget> _success(Confirmed confirmed) {
    final registration = confirmed.registration;
    final mode = registration.assigned ? DeviceMode.assignedDevice : DeviceMode.factoryKiosk;
    final status = confirmed.offline ? 'Active when last checked' : 'Active';
    final id = registration.terminalId;
    return [
      if (widget.preview)
        const Text('Preview sample: nothing was registered.',
            textAlign: TextAlign.center, style: TextStyle(color: FacePointColors.warning, fontSize: 12)),
      if (confirmed.offline)
        Text(
          'Offline: showing what the server confirmed on ${_when(confirmed.at)}.',
          textAlign: TextAlign.center,
          style: const TextStyle(color: FacePointColors.warning, fontSize: 13),
        ),
      const SizedBox(height: 8),
      const Center(child: _SuccessMark()),
      const SizedBox(height: 14),
      const Entrance(
        index: 1,
        child: Column(
          children: [
            Text('Device Registered Successfully!',
                textAlign: TextAlign.center,
                style: TextStyle(color: Colors.white, fontSize: 23, fontWeight: FontWeight.w800)),
            SizedBox(height: 8),
            Text('Your JOY FacePoint device has been securely registered and connected to your organization.',
                textAlign: TextAlign.center, style: TextStyle(color: FacePointColors.darkSecondaryText)),
            SizedBox(height: 10),
            _Badge('REGISTRATION VERIFIED'),
          ],
        ),
      ),
      const SizedBox(height: 16),
      Entrance(
        index: 2,
        child: _Card(
          title: 'Registered Device Details',
          children: [
            _Row(Icons.tag, 'Device ID', id.length > 4 ? '••••${id.substring(id.length - 4)}' : '••••'),
            _Row(Icons.qr_code_2, 'Serial number', registration.serialNumber),
            _Row(Icons.apartment, 'Organization', registration.organizationName),
            _Row(Icons.devices, 'Device mode', mode.label),
            _Row(Icons.verified_outlined, 'Status', status),
            _Row(Icons.location_on_outlined, 'Factory / location', registration.workLocationName),
          ],
        ),
      ),
      const SizedBox(height: 12),
      Entrance(
        index: 3,
        child: _Card(
          title: 'Security Status',
          children: [
            const _Row(Icons.key, 'Registration key', 'Accepted'),
            const _Row(Icons.apartment, 'Organization link', 'Confirmed'),
            _Row(Icons.power_settings_new, 'Device activation', status),
            const _Row(Icons.phonelink_lock, 'Hardware identity', 'Not available'),
          ],
        ),
      ),
      const SizedBox(height: 12),
      const Entrance(
        index: 4,
        child: _Card(
          title: 'What\'s Next?',
          children: [
            Text('Let\'s configure your factory location, attendance gates and operating settings.',
                style: TextStyle(color: FacePointColors.darkSecondaryText, fontSize: 13)),
            SizedBox(height: 8),
            _Row(Icons.check_circle, 'Device registration', 'Completed', color: FacePointColors.success),
            _Row(Icons.arrow_circle_right, 'Factory setup', 'Next', color: FacePointColors.aiCyan),
            _Row(Icons.radio_button_unchecked, 'Final configuration', 'Pending', color: Colors.white38),
          ],
        ),
      ),
      const SizedBox(height: 16),
      Entrance(
        index: 5,
        scaleFrom: 0.96,
        child: PressScale(
          child: FilledButton(
            onPressed: _continue,
            child: const Row(
              mainAxisAlignment: MainAxisAlignment.center,
              children: [
                Flexible(child: Text('Continue to Factory Setup', textAlign: TextAlign.center)),
                SizedBox(width: 10),
                Icon(Icons.arrow_forward),
              ],
            ),
          ),
        ),
      ),
      TextButton(
        onPressed: () => _details(confirmed, mode),
        style: TextButton.styleFrom(foregroundColor: FacePointColors.aiCyan),
        child: const Text('View Registration Details'),
      ),
    ];
  }

  void _details(Confirmed confirmed, DeviceMode mode) => showModalBottomSheet<void>(
        context: context,
        isScrollControlled: true,
        backgroundColor: FacePointColors.darkSurface,
        builder: (context) => SafeArea(
          child: SingleChildScrollView(
            padding: const EdgeInsets.all(20),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                const Text('Registration Details',
                    style: TextStyle(color: Colors.white, fontSize: 19, fontWeight: FontWeight.w800)),
                const SizedBox(height: 10),
                _Row(Icons.schedule, 'Last confirmed', _when(confirmed.at)),
                _Row(Icons.devices, 'Device mode', mode.label),
                const _Row(Icons.label_outline, 'Device name', 'Not sent by the server'),
                const _Row(Icons.event, 'Registered on', 'Not sent by the server'),
                const SizedBox(height: 12),
                FilledButton(onPressed: () => Navigator.of(context).pop(), child: const Text('Close')),
              ],
            ),
          ),
        ),
      );

  static String _when(DateTime at) => '${dateText(at.toLocal())} ${clockText(at.toLocal())}';
}

/// Green check with one ring spreading out from it.
class _SuccessMark extends StatelessWidget {
  const _SuccessMark();

  @override
  Widget build(BuildContext context) => SizedBox.square(
        dimension: 120,
        child: Stack(
          alignment: Alignment.center,
          children: [
            TweenAnimationBuilder<double>(
              tween: Tween(begin: reducedMotion(context) ? 1 : 0, end: 1),
              duration: const Duration(milliseconds: 900),
              curve: Curves.easeOut,
              builder: (context, t, _) => Container(
                width: 80 + 40 * t,
                height: 80 + 40 * t,
                decoration: BoxDecoration(
                  shape: BoxShape.circle,
                  border: Border.all(color: FacePointColors.success.withValues(alpha: 0.6 * (1 - t)), width: 3),
                ),
              ),
            ),
            const ResultBadge(color: FacePointColors.success, icon: Icons.check, drawCheck: true),
          ],
        ),
      );
}

class _Badge extends StatelessWidget {
  final String text;
  const _Badge(this.text);

  @override
  Widget build(BuildContext context) => Container(
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 5),
        decoration: BoxDecoration(
          color: FacePointColors.success.withValues(alpha: 0.18),
          borderRadius: BorderRadius.circular(20),
          border: Border.all(color: FacePointColors.success),
        ),
        child: Text(text,
            textAlign: TextAlign.center,
            style: const TextStyle(color: FacePointColors.electricLime, fontSize: 11, fontWeight: FontWeight.w800)),
      );
}

class _Card extends StatelessWidget {
  final String title;
  final List<Widget> children;
  const _Card({required this.title, required this.children});

  @override
  Widget build(BuildContext context) => Container(
        padding: const EdgeInsets.all(16),
        decoration: BoxDecoration(
          color: FacePointColors.glassCardStrong,
          borderRadius: BorderRadius.circular(16),
          border: Border.all(color: Colors.white12),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(title, style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w800, fontSize: 15)),
            const SizedBox(height: 8),
            ...children,
          ],
        ),
      );
}

class _Row extends StatelessWidget {
  final IconData icon;
  final String label;
  final String value;
  final Color color;
  const _Row(this.icon, this.label, this.value, {this.color = FacePointColors.aiCyan});

  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.symmetric(vertical: 5),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Icon(icon, size: 17, color: color),
            const SizedBox(width: 10),
            Expanded(child: Text(label, style: const TextStyle(color: FacePointColors.darkSecondaryText, fontSize: 13))),
            const SizedBox(width: 10),
            Expanded(
              child: Text(value.isEmpty ? 'Not available' : value,
                  textAlign: TextAlign.right, style: const TextStyle(color: Colors.white, fontSize: 13)),
            ),
          ],
        ),
      );
}
