import 'dart:math';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../core/models/terminal_models.dart';
import '../core/services/qr_camera.dart';
import '../core/services/qr_validation.dart';
import 'brand.dart';
import 'motion.dart';
import 'onboarding_widgets.dart';
import 'theme.dart';

enum _State { starting, ready, detected, validating, result, denied, unavailable }

/// Screen 04, route `/qr-registration`. Reading a code registers nothing.
class QrScannerScreen extends StatefulWidget {
  final DeviceMode? mode;
  final QrCamera Function() camera;
  final QrValidator validate;

  /// No camera; sample answers, clearly labelled.
  final bool preview;

  const QrScannerScreen({
    super.key,
    required this.mode,
    required this.camera,
    required this.validate,
    required this.preview,
  });

  @override
  State<QrScannerScreen> createState() => _QrScannerScreenState();
}

class _QrScannerScreenState extends State<QrScannerScreen> with WidgetsBindingObserver {
  QrCamera? _camera;
  _State _state = _State.starting;
  QrResult? _result;
  bool _torch = false;
  bool _noTorch = false;
  bool _suspended = false;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _start();
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _stop();
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) {
      if (_suspended) _start();
      _suspended = false;
    } else if (_state == _State.ready) {
      // Only an open camera: the permission dialog also makes the app inactive.
      _suspended = true;
      _stop();
      setState(() => _state = _State.starting);
    }
  }

  Future<void> _start() async {
    if (widget.mode == null) return;
    setState(() {
      _state = widget.preview ? _State.ready : _State.starting;
      _result = null;
      _torch = false;
    });
    if (widget.preview) return;
    _stop();
    final camera = _camera = widget.camera();
    try {
      await camera.open(_scanned);
      if (mounted && _camera == camera) setState(() => _state = _State.ready);
    } on CameraDenied {
      if (mounted) setState(() => _state = _State.denied);
    } catch (_) {
      if (mounted) setState(() => _state = _State.unavailable);
    }
  }

  void _stop() {
    _camera?.close();
    _camera = null;
  }

  Future<void> _scanned(String code) async {
    if (!mounted || _state != _State.ready) return;
    HapticFeedback.mediumImpact();
    setState(() => _state = _State.detected);
    await Future<void>.delayed(reducedMotion(context) ? Duration.zero : const Duration(milliseconds: 400));
    if (!mounted) return;
    _stop();
    setState(() => _state = _State.validating);
    QrResult result;
    try {
      // Untrusted input: nothing this long is a registration code.
      result = code.length > 2048 ? const QrResult(QrVerdict.invalid) : await widget.validate(code, widget.mode!);
    } catch (_) {
      result = const QrResult(QrVerdict.offline);
    }
    if (mounted) _show(result);
  }

  void _show(QrResult result) => setState(() {
    _result = result;
    _state = _State.result;
  });

  Future<void> _toggleTorch() async {
    try {
      await _camera!.setTorch(!_torch);
      if (mounted) setState(() => _torch = !_torch);
    } catch (_) {
      if (mounted) setState(() => _noTorch = true);
    }
  }

  @override
  Widget build(BuildContext context) {
    final mode = widget.mode;
    return Scaffold(
      backgroundColor: FacePointColors.navy,
      body: SafeArea(
        child: Center(
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 520),
            child: Column(
              children: [
                const OnboardingHeader(step: 2),
                Expanded(
                  child: SingleChildScrollView(
                    padding: const EdgeInsets.fromLTRB(18, 16, 18, 18),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        const Text(
                          'Scan Registration QR',
                          textAlign: TextAlign.center,
                          style: TextStyle(fontSize: 24, fontWeight: FontWeight.w800, color: Colors.white),
                        ),
                        const SizedBox(height: 6),
                        const Text(
                          'Position the organization-issued QR code inside the scanning frame.',
                          textAlign: TextAlign.center,
                          style: TextStyle(color: FacePointColors.supporting),
                        ),
                        if (mode == null) ...[
                          const SizedBox(height: 20),
                          const Text(
                            'Choose a device mode first.',
                            textAlign: TextAlign.center,
                            style: TextStyle(color: Colors.white),
                          ),
                        ] else ...[
                          const SizedBox(height: 8),
                          Text(
                            mode.label,
                            textAlign: TextAlign.center,
                            style: const TextStyle(color: FacePointColors.cyan, fontWeight: FontWeight.w700),
                          ),
                          const SizedBox(height: 14),
                          ..._body(context, mode),
                        ],
                        const SizedBox(height: 12),
                        OutlinedButton.icon(
                          onPressed: () => Navigator.of(context).maybePop(),
                          style: OutlinedButton.styleFrom(
                            foregroundColor: Colors.white,
                            minimumSize: const Size.fromHeight(52),
                            side: const BorderSide(color: Colors.white38),
                            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                          ),
                          icon: const Icon(Icons.keyboard),
                          label: const Text('Enter Registration Code Manually', textAlign: TextAlign.center),
                        ),
                      ],
                    ),
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }

  List<Widget> _body(BuildContext context, DeviceMode mode) => switch (_state) {
    _State.result => _verdict(mode),
    _State.denied => [
      _Notice(
        icon: Icons.no_photography,
        color: FacePointColors.warning,
        title: 'Camera Permission Needed',
        detail:
            'The camera is only used to read the registration code. If Android no longer asks, '
            'allow Camera for this app in Settings > Apps.',
        action: ('Retry', _start),
      ),
    ],
    _State.unavailable => [
      _Notice(
        icon: Icons.videocam_off,
        color: FacePointColors.warning,
        title: 'Camera Unavailable',
        detail: 'Enter the registration code manually, or try the camera again.',
        action: ('Retry', _start),
      ),
    ],
    _ => _scanner(context),
  };

  List<Widget> _scanner(BuildContext context) {
    final found = _state == _State.detected || _state == _State.validating;
    final side = min(MediaQuery.sizeOf(context).width - 36, MediaQuery.sizeOf(context).height * 0.42);
    return [
      Center(
        child: SizedBox.square(
          dimension: side,
          child: ClipRRect(
            borderRadius: BorderRadius.circular(18),
            child: Stack(
              fit: StackFit.expand,
              children: [
                if (_state == _State.starting)
                  const Center(child: CircularProgressIndicator(color: FacePointColors.cyan))
                else
                  widget.preview
                      ? const ColoredBox(color: FacePointColors.navy2)
                      : _camera?.preview() ?? const SizedBox(),
                ScanGlow(
                  builder: (context, t) => CustomPaint(
                    painter: _FramePainter(t: t, found: found, scanning: _state == _State.ready),
                  ),
                ),
                if (_state == _State.validating)
                  const Center(child: CircularProgressIndicator(color: FacePointColors.success)),
              ],
            ),
          ),
        ),
      ),
      const SizedBox(height: 14),
      Semantics(
        liveRegion: true,
        child: Text(
          switch (_state) {
            _State.starting => 'Starting Camera...',
            _State.detected => 'QR Code Detected',
            _State.validating => 'Validating Registration...',
            _ => 'Camera Ready',
          },
          textAlign: TextAlign.center,
          style: TextStyle(
            color: found ? FacePointColors.success : Colors.white,
            fontSize: 16,
            fontWeight: FontWeight.w800,
          ),
        ),
      ),
      const SizedBox(height: 10),
      const Text(
        'Align QR Code Within Frame',
        textAlign: TextAlign.center,
        style: TextStyle(color: Colors.white),
      ),
      const SizedBox(height: 4),
      const Text(
        'Hold it steady, keep the whole code visible and use good light.',
        textAlign: TextAlign.center,
        style: TextStyle(color: FacePointColors.supporting, fontSize: 13),
      ),
      const SizedBox(height: 10),
      if (widget.preview) ...[
        const Text(
          'Preview: the camera is not used. Sample answers:',
          textAlign: TextAlign.center,
          style: TextStyle(color: FacePointColors.warning, fontSize: 12),
        ),
        const SizedBox(height: 8),
        Wrap(
          alignment: WrapAlignment.center,
          spacing: 8,
          runSpacing: 8,
          children: [
            for (final (label, verdict) in const [
              ('not set up', QrVerdict.pending),
              ('verified', QrVerdict.valid),
              ('invalid', QrVerdict.invalid),
              ('expired', QrVerdict.expired),
              ('already used', QrVerdict.used),
              ('offline', QrVerdict.offline),
            ])
              ActionChip(
                label: Text('Sample: $label'),
                onPressed: () => _show(QrResult(verdict, organization: 'Sample Factory')),
              ),
          ],
        ),
      ] else
        Center(
          child: TextButton.icon(
            onPressed: _state == _State.ready && !_noTorch ? _toggleTorch : null,
            style: TextButton.styleFrom(
              foregroundColor: _torch ? FacePointColors.cyan : Colors.white,
              disabledForegroundColor: Colors.white38,
            ),
            icon: Icon(_torch ? Icons.flashlight_on : Icons.flashlight_off),
            label: Text(_noTorch ? 'Flashlight not available' : 'Flashlight ${_torch ? 'on' : 'off'}'),
          ),
        ),
    ];
  }

  List<Widget> _verdict(DeviceMode mode) {
    final result = _result!;
    final (title, detail) = switch (result.verdict) {
      QrVerdict.valid => ('Registration Code Verified', 'The server accepted this code. Registration is not finished.'),
      QrVerdict.invalid => ('Invalid Registration QR', 'This is not a registration code your organization issued.'),
      QrVerdict.expired => ('Registration QR Expired', 'Ask your administrator to issue a fresh code.'),
      QrVerdict.used => ('Registration Code Already Used', 'A code works once. Ask your administrator for a new one.'),
      QrVerdict.offline => (
        'Unable to Verify QR',
        'A code can only be checked while connected. Nothing was registered.',
      ),
      QrVerdict.pending => (
        'QR Registration Not Set Up',
        'The server cannot check registration codes yet. Nothing was registered; enter the key manually.',
      ),
    };
    final valid = result.verdict == QrVerdict.valid;
    final color = valid ? FacePointColors.success : FacePointColors.error;
    final expires = result.expiresAt;
    return [
      if (widget.preview)
        const Text(
          'Preview sample: nothing was checked.',
          textAlign: TextAlign.center,
          style: TextStyle(color: FacePointColors.warning, fontSize: 12),
        ),
      _Notice(
        icon: valid ? Icons.check : Icons.error_outline,
        color: color,
        title: title,
        detail: detail,
        lines: [
          if (valid) ...[
            if (result.organization != null) result.organization!,
            mode.label,
            if (expires != null) 'Valid until ${dateText(expires.toLocal())} ${clockText(expires.toLocal())}',
          ],
        ],
        action: valid
            // Hands the answer back to registration, which has to complete it.
            ? ('Continue Registration', () => Navigator.of(context).pop(result))
            : ('Try Again', _start),
      ),
    ];
  }
}

class _Notice extends StatelessWidget {
  final IconData icon;
  final Color color;
  final String title;
  final String detail;
  final List<String> lines;
  final (String, VoidCallback) action;
  const _Notice({
    required this.icon,
    required this.color,
    required this.title,
    required this.detail,
    required this.action,
    this.lines = const [],
  });

  @override
  Widget build(BuildContext context) => Entrance(
    scaleFrom: 0.96,
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        const SizedBox(height: 8),
        Center(
          child: ResultBadge(color: color, icon: icon, drawCheck: icon == Icons.check),
        ),
        const SizedBox(height: 14),
        Semantics(
          liveRegion: true,
          child: Text(
            title,
            textAlign: TextAlign.center,
            style: const TextStyle(color: Colors.white, fontSize: 19, fontWeight: FontWeight.w800),
          ),
        ),
        const SizedBox(height: 8),
        Text(
          detail,
          textAlign: TextAlign.center,
          style: const TextStyle(color: FacePointColors.supporting),
        ),
        for (final line in lines)
          Padding(
            padding: const EdgeInsets.only(top: 6),
            child: Text(
              line,
              textAlign: TextAlign.center,
              style: const TextStyle(color: Colors.white),
            ),
          ),
        const SizedBox(height: 16),
        FilledButton(onPressed: action.$2, child: Text(action.$1)),
      ],
    ),
  );
}

/// Dimmed surround, four corners and the scan line.
class _FramePainter extends CustomPainter {
  final double t;
  final bool found;
  final bool scanning;
  const _FramePainter({required this.t, required this.found, required this.scanning});

  @override
  void paint(Canvas canvas, Size size) {
    final color = found ? FacePointColors.success : FacePointColors.cyan;
    final frame = Rect.fromCenter(
      center: size.center(Offset.zero),
      width: size.width * (found ? 0.68 : 0.72),
      height: size.height * (found ? 0.68 : 0.72),
    );
    canvas.drawPath(
      Path.combine(
        PathOperation.difference,
        Path()..addRect(Offset.zero & size),
        Path()..addRRect(RRect.fromRectAndRadius(frame, const Radius.circular(12))),
      ),
      Paint()..color = const Color(0x99030D1C),
    );
    canvas.save();
    canvas.translate(frame.left, frame.top);
    BracketPainter(color.withValues(alpha: 0.6 + 0.4 * t)).paint(canvas, frame.size);
    canvas.restore();
    if (!scanning) return;
    final y = frame.top + 8 + (frame.height - 16) * t;
    final line = Offset(frame.left + 10, y) & Size(frame.width - 20, 2);
    canvas.drawRect(
      line.inflate(3),
      Paint()
        ..color = color.withValues(alpha: 0.35)
        ..maskFilter = const MaskFilter.blur(BlurStyle.normal, 6),
    );
    canvas.drawRect(line, Paint()..color = color);
  }

  @override
  bool shouldRepaint(_FramePainter old) => old.t != t || old.found != found || old.scanning != scanning;
}
