import 'dart:async';

import 'package:flutter/material.dart';

import '../core/models/terminal_models.dart';
import 'theme.dart';

/// What one scan produced. [status] is null when nothing was recorded.
class ScanResult {
  final AttendanceAction action;
  final SyncStatus? status;
  final String message;
  final DateTime at;
  final String name;
  final String code;
  final String shift;

  const ScanResult({
    required this.action,
    required this.status,
    required this.message,
    required this.at,
    this.name = '',
    this.code = '',
    this.shift = '',
  });

  const ScanResult.refused(AttendanceAction action, String message, DateTime at)
      : this(action: action, status: null, message: message, at: at);

  ScanResult withStatus(SyncStatus status, String message) =>
      ScanResult(action: action, status: status, message: message, at: at, name: name, code: code, shift: shift);
}

class ResultScreen extends StatefulWidget {
  final ScanResult result;
  final String location;
  final VoidCallback onDone;
  const ResultScreen({super.key, required this.result, required this.location, required this.onDone});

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

  @override
  Widget build(BuildContext context) {
    final r = widget.result;
    final (color, icon, title) = switch (r.status) {
      SyncStatus.synced => (FacePointColors.success, Icons.check, '${r.action.label} Successful'),
      SyncStatus.pending => (FacePointColors.warning, Icons.cloud_off, 'Saved on this device'),
      SyncStatus.flagged => (FacePointColors.warning, Icons.flag, 'Needs HR review'),
      null => (FacePointColors.error, Icons.close, 'Not recorded'),
    };

    return Scaffold(
      body: DecoratedBox(
        decoration: BoxDecoration(
          gradient: LinearGradient(
            begin: Alignment.topCenter,
            end: Alignment.center,
            colors: [color.withValues(alpha: 0.18), FacePointColors.background],
          ),
        ),
        child: SafeArea(
          child: Center(
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 460),
              child: Column(
                children: [
                  Expanded(
                    child: ListView(
                      padding: const EdgeInsets.all(20),
                      children: [
                        CircleAvatar(radius: 40, backgroundColor: color, child: Icon(icon, size: 44, color: Colors.white)),
                        const SizedBox(height: 16),
                        Semantics(
                          liveRegion: true,
                          child: Text(
                            title,
                            textAlign: TextAlign.center,
                            style: const TextStyle(fontSize: 26, fontWeight: FontWeight.w800, color: FacePointColors.text),
                          ),
                        ),
                        const SizedBox(height: 6),
                        Text(
                          r.message,
                          textAlign: TextAlign.center,
                          style: const TextStyle(color: FacePointColors.textMuted),
                        ),
                        if (r.status != null) ..._details(r, color),
                      ],
                    ),
                  ),
                  Padding(
                    padding: const EdgeInsets.all(20),
                    child: FilledButton(
                      onPressed: widget.onDone,
                      child: Text(switch (r.status) {
                        SyncStatus.synced => 'OK (closes in 5s)',
                        null => 'Back',
                        _ => 'OK',
                      }),
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }

  List<Widget> _details(ScanResult r, Color color) => [
        const SizedBox(height: 20),
        _card(
          child: Row(
            children: [
              CircleAvatar(
                radius: 28,
                backgroundColor: FacePointColors.background,
                child: Text(
                  r.name.isEmpty ? '?' : r.name[0],
                  style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w700, color: FacePointColors.blue),
                ),
              ),
              const SizedBox(width: 14),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(r.name, style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w700)),
                    Text(r.code, style: const TextStyle(color: FacePointColors.textMuted)),
                  ],
                ),
              ),
            ],
          ),
        ),
        const SizedBox(height: 12),
        _card(
          tint: color.withValues(alpha: 0.10),
          child: Column(
            children: [
              Text('${r.action.label} time', style: const TextStyle(color: FacePointColors.textMuted)),
              Text(clockText(r.at), style: const TextStyle(fontSize: 36, fontWeight: FontWeight.w800)),
              Text(dateText(r.at), style: const TextStyle(color: FacePointColors.textMuted)),
            ],
          ),
        ),
        const SizedBox(height: 12),
        _card(
          child: Column(
            children: [
              _row(Icons.schedule, 'Shift', r.shift),
              const Divider(height: 20, color: FacePointColors.border),
              _row(Icons.location_on_outlined, 'Location', widget.location),
            ],
          ),
        ),
      ];

  Widget _card({required Widget child, Color tint = Colors.white}) => Container(
        width: double.infinity,
        padding: const EdgeInsets.all(14),
        decoration: BoxDecoration(
          color: tint,
          borderRadius: BorderRadius.circular(16),
          border: Border.all(color: FacePointColors.border),
        ),
        child: child,
      );

  Widget _row(IconData icon, String label, String value) => Row(
        children: [
          Icon(icon, size: 20, color: FacePointColors.textMuted),
          const SizedBox(width: 10),
          Text(label, style: const TextStyle(color: FacePointColors.textMuted)),
          const SizedBox(width: 12),
          Expanded(child: Text(value, textAlign: TextAlign.right, style: const TextStyle(fontWeight: FontWeight.w600))),
        ],
      );
}
