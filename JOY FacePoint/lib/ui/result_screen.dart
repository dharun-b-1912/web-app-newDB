import 'dart:async';

import 'package:flutter/material.dart';

import '../core/models/terminal_models.dart';
import 'motion.dart';
import 'theme.dart';

export '../core/models/terminal_models.dart' show Refusal, ScanResult;

class ResultScreen extends StatefulWidget {
  final ScanResult result;
  final String location;
  final VoidCallback onDone;
  final VoidCallback? onRetry;
  const ResultScreen({super.key, required this.result, required this.location, required this.onDone, this.onRetry});

  @override
  State<ResultScreen> createState() => _ResultScreenState();
}

class _ResultScreenState extends State<ResultScreen> {
  Timer? _timer;

  @override
  void initState() {
    super.initState();
    // Only a confirmed punch closes itself; anything else must be read first.
    if (widget.result.status == SyncStatus.synced) _timer = Timer(const Duration(seconds: 5), widget.onDone);
  }

  @override
  void dispose() {
    _timer?.cancel();
    super.dispose();
  }

  (Color, IconData, String) get _look {
    final r = widget.result;
    return switch (r.status) {
      SyncStatus.synced => switch (r.action) {
          AttendanceAction.checkIn => (FacePointColors.success, Icons.check, 'Check-In Successful'),
          AttendanceAction.checkOut => (FacePointColors.success, Icons.check, 'Check-Out Successful'),
          AttendanceAction.breakStart => (FacePointColors.success, Icons.coffee, 'Break Started'),
          AttendanceAction.breakEnd => (FacePointColors.success, Icons.coffee, 'Break Ended'),
        },
      SyncStatus.pending => (FacePointColors.information, Icons.cloud_off, 'Attendance Saved (Offline)'),
      SyncStatus.flagged => (FacePointColors.warning, Icons.flag, 'Needs HR review'),
      null => switch (r.refusal) {
          Refusal.unknownFace => (FacePointColors.error, Icons.no_accounts, 'Face Not Recognized'),
          Refusal.liveness => (FacePointColors.error, Icons.gpp_bad, 'Liveness Check Failed'),
          Refusal.quality => (FacePointColors.warning, Icons.warning_amber, 'Camera Quality Issue'),
          Refusal.other => (FacePointColors.error, Icons.close, 'Not recorded'),
        },
    };
  }

  @override
  Widget build(BuildContext context) {
    final r = widget.result;
    final (color, icon, title) = _look;
    final refused = r.status == null;

    return Scaffold(
      backgroundColor: Color.alphaBlend(color.withValues(alpha: 0.05), Colors.white),
      body: Stack(
        children: [
          Positioned(top: 0, left: 0, right: 0, height: 150, child: CustomPaint(painter: _WavePainter(color))),
          SafeArea(
            child: Center(
              child: ConstrainedBox(
                constraints: const BoxConstraints(maxWidth: 480),
                child: Column(
                  children: [
                    Expanded(
                      child: ListView(
                        padding: const EdgeInsets.fromLTRB(18, 22, 18, 8),
                        children: [
                          Center(
                            child: ResultBadge(color: color, icon: icon, drawCheck: r.status == SyncStatus.synced),
                          ),
                          const SizedBox(height: 14),
                          Semantics(
                            liveRegion: true,
                            child: Text(
                              title,
                              textAlign: TextAlign.center,
                              style: TextStyle(fontSize: 26, fontWeight: FontWeight.w800, color: _darker(color)),
                            ),
                          ),
                          const SizedBox(height: 6),
                          Text(r.message,
                              textAlign: TextAlign.center, style: const TextStyle(color: FacePointColors.lightSecondaryText)),
                          for (final (i, card) in (refused ? _tips(r, color) : _details(r, color)).indexed)
                            Entrance(index: i ~/ 2, child: card),
                        ],
                      ),
                    ),
                    Padding(padding: const EdgeInsets.fromLTRB(18, 8, 18, 16), child: _buttons(r)),
                  ],
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }

  static Color _darker(Color c) => Color.lerp(c, Colors.black, 0.25)!;

  Widget _buttons(ScanResult r) {
    if (r.status != null) {
      return FilledButton.icon(
        onPressed: widget.onDone,
        icon: const Icon(Icons.check),
        label: Text(r.status == SyncStatus.synced ? 'OK  (Auto close in 5s)' : 'OK'),
      );
    }
    return Column(
      children: [
        if (widget.onRetry != null) ...[
          FilledButton.icon(
            onPressed: widget.onRetry,
            icon: const Icon(Icons.refresh),
            label: const Text('Retry Face Scan'),
          ),
          const SizedBox(height: 10),
        ],
        OutlinedButton.icon(
          onPressed: widget.onDone,
          style: OutlinedButton.styleFrom(
            minimumSize: const Size.fromHeight(52),
            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
          ),
          icon: const Icon(Icons.home_outlined),
          label: const Text('Back to home'),
        ),
        const SizedBox(height: 8),
        const Text('Need help? Contact HR.', style: TextStyle(color: FacePointColors.lightSecondaryText, fontSize: 13)),
      ],
    );
  }

  List<Widget> _tips(ScanResult r, Color color) {
    final tips = switch (r.refusal) {
      Refusal.unknownFace => ['Look straight at the camera', 'Ask your admin if you are enrolled'],
      Refusal.liveness => ['Use your real face, not a photo or screen', 'Hold still and look at the camera'],
      Refusal.quality => ['Stand in a well-lit area', 'Keep your face within the frame', 'Remove cap, mask or sunglasses'],
      Refusal.other => const <String>[],
    };
    if (tips.isEmpty) return const [];
    return [
      const SizedBox(height: 22),
      Center(child: Icon(Icons.face_retouching_off, size: 110, color: color.withValues(alpha: 0.35))),
      const SizedBox(height: 22),
      _card(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Text('Tips for a better scan', style: TextStyle(fontWeight: FontWeight.w700)),
            for (final tip in tips)
              Padding(
                padding: const EdgeInsets.only(top: 8),
                child: Row(
                  children: [
                    const Icon(Icons.check, size: 18, color: FacePointColors.success),
                    const SizedBox(width: 8),
                    Expanded(child: Text(tip)),
                  ],
                ),
              ),
          ],
        ),
      ),
    ];
  }

  List<Widget> _details(ScanResult r, Color color) {
    final rows = [
      if (r.shift.isNotEmpty) (Icons.calendar_month_outlined, 'Shift', r.shift),
      for (final (label, value) in r.extra) (Icons.schedule, label, value),
      (Icons.location_on_outlined, 'Location', widget.location),
    ];
    final (timeLabel, timeIcon) = switch (r.action) {
      AttendanceAction.checkIn => ('Checked In At', Icons.login),
      AttendanceAction.checkOut => ('Checked Out At', Icons.logout),
      AttendanceAction.breakStart => ('Break Start At', Icons.play_circle_outline),
      AttendanceAction.breakEnd => ('Break End At', Icons.stop_circle_outlined),
    };
    return [
      const SizedBox(height: 16),
      _card(
        child: Row(
          children: [
            Container(
              width: 68,
              height: 78,
              decoration: BoxDecoration(
                borderRadius: BorderRadius.circular(12),
                gradient: const LinearGradient(
                  begin: Alignment.topCenter,
                  end: Alignment.bottomCenter,
                  colors: [FacePointColors.mintSurface, FacePointColors.lightBorder],
                ),
              ),
              child: const Icon(Icons.person, size: 50, color: FacePointColors.darkSurface),
            ),
            const SizedBox(width: 14),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(r.name, style: const TextStyle(fontSize: 19, fontWeight: FontWeight.w800)),
                  Text(r.code, style: const TextStyle(color: FacePointColors.lightSecondaryText)),
                  if (r.department.isNotEmpty)
                    Padding(
                      padding: const EdgeInsets.only(top: 4),
                      child: Row(
                        children: [
                          const Icon(Icons.groups_outlined, size: 18, color: FacePointColors.lightSecondaryText),
                          const SizedBox(width: 6),
                          Expanded(child: Text(r.department)),
                        ],
                      ),
                    ),
                ],
              ),
            ),
          ],
        ),
      ),
      const SizedBox(height: 12),
      Container(
        width: double.infinity,
        padding: const EdgeInsets.all(14),
        decoration: BoxDecoration(color: color.withValues(alpha: 0.12), borderRadius: BorderRadius.circular(16)),
        child: Row(
          children: [
            Icon(timeIcon, size: 36, color: color),
            Expanded(
              child: Column(
                children: [
                  Text(timeLabel, style: TextStyle(color: _darker(color), fontWeight: FontWeight.w600)),
                  Text(clockText(r.at),
                      style: TextStyle(fontSize: 34, fontWeight: FontWeight.w800, color: _darker(color))),
                  Text(dateText(r.at), style: const TextStyle(color: FacePointColors.lightSecondaryText)),
                ],
              ),
            ),
            const SizedBox(width: 36),
          ],
        ),
      ),
      const SizedBox(height: 12),
      _card(
        child: Column(
          children: [
            for (var i = 0; i < rows.length; i++) ...[
              if (i > 0) const Divider(height: 18, color: FacePointColors.lightBorder),
              Row(
                children: [
                  Icon(rows[i].$1, size: 20, color: FacePointColors.lightSecondaryText),
                  const SizedBox(width: 10),
                  Text(rows[i].$2, style: const TextStyle(color: FacePointColors.lightSecondaryText)),
                  const SizedBox(width: 12),
                  Expanded(
                    child: Text(rows[i].$3,
                        textAlign: TextAlign.right, style: const TextStyle(fontWeight: FontWeight.w700)),
                  ),
                ],
              ),
            ],
          ],
        ),
      ),
    ];
  }

  Widget _card({required Widget child}) => Container(
        width: double.infinity,
        padding: const EdgeInsets.all(14),
        decoration: BoxDecoration(
          color: Colors.white,
          borderRadius: BorderRadius.circular(16),
          border: Border.all(color: FacePointColors.lightBorder),
          boxShadow: const [BoxShadow(color: FacePointColors.softShadow, blurRadius: 12, offset: Offset(0, 4))],
        ),
        child: child,
      );
}

class _WavePainter extends CustomPainter {
  final Color color;
  const _WavePainter(this.color);

  @override
  void paint(Canvas canvas, Size size) {
    Path wave(double depth, double lift) => Path()
      ..lineTo(0, size.height * depth)
      ..quadraticBezierTo(size.width * 0.25, size.height * (depth - lift), size.width * 0.5, size.height * depth)
      ..quadraticBezierTo(size.width * 0.75, size.height * (depth + lift), size.width, size.height * depth)
      ..lineTo(size.width, 0)
      ..close();
    canvas.drawPath(wave(0.62, 0.22), Paint()..color = color.withValues(alpha: 0.18));
    canvas.drawPath(wave(0.36, -0.18), Paint()..color = color.withValues(alpha: 0.55));
  }

  @override
  bool shouldRepaint(_WavePainter old) => old.color != color;
}
