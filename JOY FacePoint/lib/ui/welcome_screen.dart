import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import 'motion.dart';
import 'theme.dart';

// Colours taken from the welcome artwork, which is light unlike the rest of the app.
const _navy = FacePointColors.lightPrimaryText;
const _green = FacePointColors.deepEmerald;
const _paper = FacePointColors.artworkPaper;

// assets/welcome.webp: size, and the rows where its logo starts, is centred and ends.
const _artWidth = 940.0, _artHeight = 1672.0, _logoTop = 440.0, _logoMiddle = 765.0, _logoBottom = 1100.0;

/// Height the controls need under the logo.
const _controlsHeight = 300.0;

/// What the app actually knows about this device's registration.
enum DeviceStatus {
  checking('Checking this device...', 'Reading the saved registration', FacePointColors.darkSecondaryText, Icons.sync),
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

  @override
  Widget build(BuildContext context) => AnnotatedRegion<SystemUiOverlayStyle>(
        value: SystemUiOverlayStyle.dark,
        child: Scaffold(
          backgroundColor: _paper,
          body: LayoutBuilder(
            builder: (context, box) => Stack(
              children: [
                box.maxWidth >= 700 && box.maxWidth > box.maxHeight ? _wide(box) : _tall(box),
                Positioned(
                  top: 0,
                  right: 0,
                  child: SafeArea(
                    child: Padding(
                      padding: const EdgeInsets.all(10),
                      child: IconButton(
                        onPressed: widget.onSettings,
                        tooltip: 'Settings',
                        style: IconButton.styleFrom(backgroundColor: Colors.white, minimumSize: const Size(48, 48)),
                        icon: const Icon(Icons.settings_outlined, color: _navy),
                      ),
                    ),
                  ),
                ),
              ],
            ),
          ),
        ),
      );

  Widget _art(Alignment alignment) => Image.asset(
        'assets/welcome.webp',
        fit: BoxFit.cover,
        alignment: alignment,
        semanticLabel: 'JOY FacePoint. AI face attendance and access',
      );

  /// Phones and portrait tablets: the artwork fills the screen, controls go under its logo.
  Widget _tall(BoxConstraints box) {
    final scale = math.max(box.maxWidth / _artWidth, box.maxHeight / _artHeight);
    // On squat screens, crop the empty top of the artwork so the controls still fit.
    final spare = _artHeight * scale - box.maxHeight;
    final crop = math.max(
        0.0, [_logoBottom * scale + _controlsHeight - box.maxHeight, _logoTop * scale, spare].reduce(math.min));
    return SingleChildScrollView(
      child: ConstrainedBox(
        constraints: BoxConstraints(minHeight: box.maxHeight),
        child: Stack(
          children: [
            Positioned(top: 0, left: 0, right: 0, height: box.maxHeight,
                child: _art(Alignment(0, spare <= 0 ? -1 : crop / spare * 2 - 1))),
            Padding(
              padding: EdgeInsets.only(top: _logoBottom * scale - crop),
              child: SafeArea(top: false, child: Center(child: _controls())),
            ),
          ],
        ),
      ),
    );
  }

  /// Landscape: the logo on the left half, controls on the right.
  Widget _wide(BoxConstraints box) {
    final width = box.maxWidth / 2;
    final scale = math.max(width / _artWidth, box.maxHeight / _artHeight);
    final spare = _artHeight * scale - box.maxHeight;
    final dy = spare <= 0 ? 0.0 : ((_logoMiddle * scale - box.maxHeight / 2) / spare).clamp(0.0, 1.0);
    return Row(
      children: [
        SizedBox(width: width, height: box.maxHeight, child: _art(Alignment(0, dy * 2 - 1))),
        Expanded(
          child: SafeArea(child: Center(child: SingleChildScrollView(child: _controls()))),
        ),
      ],
    );
  }

  Widget _step(int delayMs, Widget child) => Entrance(
        delay: Duration(milliseconds: delayMs),
        duration: const Duration(milliseconds: 450),
        offsetY: 16,
        child: child,
      );

  Widget _controls() {
    final ready = widget.status != DeviceStatus.checking;
    return ConstrainedBox(
      constraints: const BoxConstraints(maxWidth: 420),
      child: Padding(
        padding: const EdgeInsets.fromLTRB(24, 0, 24, 8),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            _step(100, _StatusCard(status: widget.status)),
            const SizedBox(height: 10),
            if (!widget.online)
              const Padding(
                padding: EdgeInsets.only(bottom: 10),
                child: Text(
                  'Offline. Setup needs a network connection.',
                  textAlign: TextAlign.center,
                  style: TextStyle(color: FacePointColors.warningText, fontSize: 13, fontWeight: FontWeight.w700),
                ),
              ),
            _step(
              200,
              PressScale(
                child: FilledButton(
                  onPressed: ready ? () => _run(widget.onStartSetup) : null,
                  style: FilledButton.styleFrom(
                    backgroundColor: _green,
                    foregroundColor: Colors.white,
                    disabledBackgroundColor: FacePointColors.disabledSurface,
                    disabledForegroundColor: FacePointColors.disabledText,
                    minimumSize: const Size.fromHeight(56),
                    shape: const StadiumBorder(),
                    elevation: 3,
                  ),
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
            ),
            const SizedBox(height: 10),
            _step(
              280,
              OutlinedButton(
                onPressed: ready ? () => _run(widget.onVerifyDevice) : null,
                style: OutlinedButton.styleFrom(
                  foregroundColor: _navy,
                  backgroundColor: Colors.white,
                  side: const BorderSide(color: _green),
                  minimumSize: const Size.fromHeight(50),
                  shape: const StadiumBorder(),
                ),
                child: const Text('Already registered? Verify Device', textAlign: TextAlign.center),
              ),
            ),
            const SizedBox(height: 8),
            _step(360, _footer()),
          ],
        ),
      ),
    );
  }

  Widget _footer() => Container(
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 6),
        decoration: BoxDecoration(color: Colors.white.withValues(alpha: 0.8), borderRadius: BorderRadius.circular(12)),
        child: Column(
          children: [
            const Text('Powered by JOY PeopleHR',
                style: TextStyle(fontSize: 12, color: _navy, fontWeight: FontWeight.w600)),
            Text(
              ['JOY Corporate Solutions', if (widget.version.isNotEmpty) 'Version ${widget.version}'].join(' · '),
              textAlign: TextAlign.center,
              style: const TextStyle(fontSize: 11, color: _navy),
            ),
            if (widget.preview)
              const Text('Preview: sample data',
                  style: TextStyle(fontSize: 11, color: FacePointColors.warningText, fontWeight: FontWeight.w700)),
          ],
        ),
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
          color: Colors.white,
          borderRadius: BorderRadius.circular(14),
          border: Border.all(color: status.color.withValues(alpha: 0.6)),
        ),
        child: Semantics(
          liveRegion: true,
          child: Row(
            children: [
              // Darkened so the bright status colours stay visible on white.
              Icon(status.icon, color: Color.lerp(status.color, Colors.black, 0.35)),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(status.label,
                        style: const TextStyle(color: _navy, fontWeight: FontWeight.w700, fontSize: 14)),
                    Text(status.detail, style: const TextStyle(color: FacePointColors.lightSecondaryText, fontSize: 12)),
                  ],
                ),
              ),
            ],
          ),
        ),
      );
}
