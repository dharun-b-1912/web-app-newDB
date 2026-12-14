import 'package:flutter/material.dart';

import 'brand.dart';
import 'motion.dart';
import 'theme.dart';
import 'welcome_hero.dart';

/// What the app actually knows about this device's registration.
enum DeviceStatus {
  checking('Checking this device...', 'Reading the saved registration', FacePointColors.supporting, Icons.sync),
  notRegistered('Device not registered', 'Setup required', FacePointColors.warning, Icons.info_outline),
  registrationRequired('Registration required', 'The server did not accept the saved key', FacePointColors.warning,
      Icons.key_off_outlined),
  registered('Device registered', 'Ready for attendance', FacePointColors.success, Icons.verified_outlined),
  suspended('Device suspended', 'Contact your administrator', FacePointColors.error, Icons.block),
  expired('Registration expired', 'Register this device again', FacePointColors.error, Icons.timer_off_outlined),
  unableToVerify('Unable to verify device', 'Restart the app or check the device', FacePointColors.error,
      Icons.help_outline);

  final String label;
  final String detail;
  final Color color;
  final IconData icon;
  const DeviceStatus(this.label, this.detail, this.color, this.icon);
}

/// Screen 01, route `/welcome` (the app's home while the device has no usable key).
class WelcomeScreen extends StatefulWidget {
  final DeviceStatus status;
  final bool online;
  final Future<void> Function() onStartSetup;
  final Future<void> Function() onVerifyDevice;
  final VoidCallback onSettings;
  final bool preview;
  final String version;

  const WelcomeScreen({
    super.key,
    required this.status,
    required this.online,
    required this.onStartSetup,
    required this.onVerifyDevice,
    required this.onSettings,
    this.preview = false,
    // Set by the Flutter build from the version in pubspec.yaml.
    this.version = const String.fromEnvironment('FLUTTER_BUILD_NAME'),
  });

  @override
  State<WelcomeScreen> createState() => _WelcomeScreenState();
}

class _WelcomeScreenState extends State<WelcomeScreen> {
  bool _busy = false;

  Future<void> _run(Future<void> Function() action) async {
    if (_busy) return;
    _busy = true;
    try {
      await action();
    } finally {
      _busy = false;
    }
  }

  static const _features = [
    (Icons.face_outlined, 'Face Recognition', 'Fast employee identification'),
    (Icons.shield_outlined, 'Liveness Verification', 'Anti-spoof security checks'),
    (Icons.wifi_off, 'Offline Attendance', 'Capture events during network outages'),
    (Icons.sync, 'Automatic Synchronization', 'Sync when connectivity returns'),
  ];

  @override
  Widget build(BuildContext context) {
    final size = MediaQuery.sizeOf(context);
    final twoColumns = size.width >= 700 && size.width > size.height;

    final top = [
      _step(0, 550, _header(), scaleFrom: 0.94),
      const SizedBox(height: 14),
      _step(100, 450, _StatusCard(status: widget.status)),
      const SizedBox(height: 18),
      _step(150, 500, _heroTitle()),
      const SizedBox(height: 8),
      _step(200, 650, const Center(child: WelcomeHero(height: 190)), scaleFrom: 0.9),
    ];
    final bottom = [
      for (var i = 0; i < _features.length; i++) _step(300 + i * 80, 400, _FeatureRow(_features[i])),
      const SizedBox(height: 10),
      _step(620, 450, _actions()),
      const SizedBox(height: 14),
      _step(750, 350, _footer(), offsetY: 0),
    ];

    return Scaffold(
      backgroundColor: FacePointColors.navy,
      body: Stack(
        fit: StackFit.expand,
        children: [
          const Entrance(
            duration: Duration(milliseconds: 400),
            offsetY: 0,
            child: FactoryBackdrop(lamps: false, child: SizedBox.expand()),
          ),
          SafeArea(
            child: Center(
              child: ConstrainedBox(
                constraints: BoxConstraints(maxWidth: twoColumns ? 1040 : 480),
                child: SingleChildScrollView(
                  padding: const EdgeInsets.all(18),
                  child: twoColumns
                      ? Row(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Expanded(child: Column(children: top)),
                            const SizedBox(width: 32),
                            Expanded(child: Column(children: bottom)),
                          ],
                        )
                      : Column(children: [...top, const SizedBox(height: 14), ...bottom]),
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }

  Widget _step(int delayMs, int durationMs, Widget child, {double scaleFrom = 1, double offsetY = 16}) => Entrance(
        delay: Duration(milliseconds: delayMs),
        duration: Duration(milliseconds: durationMs),
        scaleFrom: scaleFrom,
        offsetY: offsetY,
        child: child,
      );

  Widget _header() => Row(
        children: [
          const FaceMark(size: 42, color: FacePointColors.cyan),
          const SizedBox(width: 12),
          const Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text('JOY FacePoint', style: TextStyle(fontSize: 23, fontWeight: FontWeight.w800, color: Colors.white)),
                Text('Factory Attendance Terminal', style: TextStyle(fontSize: 13, color: FacePointColors.supporting)),
              ],
            ),
          ),
          IconButton(
            onPressed: widget.onSettings,
            tooltip: 'Settings',
            style: IconButton.styleFrom(backgroundColor: Colors.white12),
            icon: const Icon(Icons.settings_outlined, color: Colors.white),
          ),
        ],
      );

  Widget _heroTitle() => const Column(
        children: [
          Text('Smart Factory Attendance',
              textAlign: TextAlign.center,
              style: TextStyle(fontSize: 23, fontWeight: FontWeight.w800, color: Colors.white)),
          SizedBox(height: 6),
          Text('Secure face verification. Seamless workforce attendance.',
              textAlign: TextAlign.center, style: TextStyle(fontSize: 14, color: FacePointColors.supporting)),
        ],
      );

  Widget _actions() {
    final ready = widget.status != DeviceStatus.checking;
    return Column(
      children: [
        if (!widget.online)
          const Padding(
            padding: EdgeInsets.only(bottom: 10),
            child: Text(
              'Offline. Setup needs a network connection.',
              textAlign: TextAlign.center,
              style: TextStyle(color: FacePointColors.warning, fontSize: 13, fontWeight: FontWeight.w600),
            ),
          ),
        PressScale(
          child: FilledButton(
            onPressed: ready ? () => _run(widget.onStartSetup) : null,
            style: FilledButton.styleFrom(disabledBackgroundColor: Colors.white12),
            child: const Row(
              mainAxisAlignment: MainAxisAlignment.center,
              children: [
                Flexible(child: Text('Start Device Setup', textAlign: TextAlign.center)),
                SizedBox(width: 10),
                Icon(Icons.arrow_forward),
              ],
            ),
          ),
        ),
        const SizedBox(height: 6),
        TextButton(
          onPressed: ready ? () => _run(widget.onVerifyDevice) : null,
          style: TextButton.styleFrom(foregroundColor: Colors.white, minimumSize: const Size.fromHeight(48)),
          child: const Text('Already registered? Verify Device', textAlign: TextAlign.center),
        ),
      ],
    );
  }

  Widget _footer() => Column(
        children: [
          const Text('Powered by JOY PeopleHR', style: TextStyle(fontSize: 12, color: FacePointColors.supporting)),
          Text(
            ['JOY Corporate Solutions', if (widget.version.isNotEmpty) 'Version ${widget.version}'].join(' · '),
            textAlign: TextAlign.center,
            style: const TextStyle(fontSize: 11, color: Colors.white54),
          ),
          if (widget.preview)
            const Text('Preview: sample data', style: TextStyle(fontSize: 11, color: FacePointColors.warning)),
        ],
      );
}

class _StatusCard extends StatelessWidget {
  final DeviceStatus status;
  const _StatusCard({required this.status});

  @override
  Widget build(BuildContext context) => AnimatedContainer(
        duration: reducedMotion(context) ? Duration.zero : const Duration(milliseconds: 250),
        width: double.infinity,
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
        decoration: BoxDecoration(
          color: const Color(0x99102C4C),
          borderRadius: BorderRadius.circular(14),
          border: Border.all(color: status.color.withValues(alpha: 0.6)),
        ),
        child: Semantics(
          liveRegion: true,
          child: Row(
            children: [
              Icon(status.icon, color: status.color),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(status.label,
                        style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w700, fontSize: 14)),
                    Text(status.detail, style: const TextStyle(color: FacePointColors.supporting, fontSize: 12)),
                  ],
                ),
              ),
            ],
          ),
        ),
      );
}

class _FeatureRow extends StatelessWidget {
  final (IconData, String, String) feature;
  const _FeatureRow(this.feature);

  @override
  Widget build(BuildContext context) => Container(
        margin: const EdgeInsets.only(bottom: 6),
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 7),
        decoration: BoxDecoration(
          color: const Color(0x80102C4C),
          borderRadius: BorderRadius.circular(16),
          border: Border.all(color: Colors.white12),
        ),
        child: Row(
          children: [
            CircleAvatar(
              radius: 18,
              backgroundColor: const Color(0x3316C7E8),
              child: Icon(feature.$1, size: 20, color: FacePointColors.cyan),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(feature.$2,
                      style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w700, fontSize: 14)),
                  Text(feature.$3, style: const TextStyle(color: FacePointColors.supporting, fontSize: 12)),
                ],
              ),
            ),
          ],
        ),
      );
}
