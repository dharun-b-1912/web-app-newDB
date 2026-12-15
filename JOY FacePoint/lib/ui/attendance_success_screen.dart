import 'dart:async';

import 'package:flutter/material.dart';

import '../core/models/terminal_models.dart';
import 'brand.dart';
import 'motion.dart';
import 'theme.dart';

/// Screens 21 and 22, routes `/check-in-success` and `/check-out-success`.
///
/// Only a punch the server acknowledged is shown as successful; every other outcome says what it is.
class AttendanceSuccessScreen extends StatefulWidget {
  /// Null when the screen was reached without a punch.
  final ScanResult? result;

  /// Which confirmation was asked for, used when there is no [result].
  final AttendanceAction action;
  final String organization;
  final String location;
  final String terminal;
  final bool preview;
  final Duration confirmFor;
  final VoidCallback onDone;
  final VoidCallback onRetry;

  const AttendanceSuccessScreen({
    super.key,
    required this.result,
    required this.organization,
    required this.location,
    required this.terminal,
    required this.onDone,
    required this.onRetry,
    this.action = AttendanceAction.checkIn,
    this.preview = false,
    this.confirmFor = const Duration(seconds: 10),
  });

  @override
  State<AttendanceSuccessScreen> createState() => _AttendanceSuccessScreenState();
}

class _AttendanceSuccessScreenState extends State<AttendanceSuccessScreen> with WidgetsBindingObserver {
  /// How long an unconfirmed outcome stays before an abandoned kiosk goes back to idle.
  static const _idleLimit = Duration(seconds: 45);

  Timer? _timer;
  late int _left;
  bool _finished = false;

  bool get _out => (widget.result?.action ?? widget.action) == AttendanceAction.checkOut;
  String get _punch => _out ? 'check-out' : 'check-in';

  PunchConfirmation? get _confirmed =>
      widget.result?.status == SyncStatus.synced ? widget.result!.confirmation : null;

  bool _away = false;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _left = (_confirmed == null ? _idleLimit : widget.confirmFor).inSeconds;
    _timer = Timer.periodic(const Duration(seconds: 1), (_) {
      if (_away) return;
      setState(() => _left--);
      if (_left <= 0) _finish(widget.onDone);
    });
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _timer?.cancel();
    super.dispose();
  }

  /// Nobody was watching while the app was hidden, so the details are cleared as soon as it is back.
  /// Mere loss of focus (a system dialog, the notification shade) changes nothing.
  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.hidden || state == AppLifecycleState.paused) _away = true;
    if (state == AppLifecycleState.resumed && _away) _finish(widget.onDone);
  }

  void _finish(VoidCallback next) {
    if (_finished) return;
    _finished = true;
    _timer?.cancel();
    next();
  }

  static const _white = TextStyle(color: Colors.white);
  static const _muted = TextStyle(color: FacePointColors.supporting, fontSize: 13);

  Widget _card(List<Widget> children, {Color border = Colors.white12, Color color = FacePointColors.navy2}) =>
      Container(
        width: double.infinity,
        margin: const EdgeInsets.only(top: 12),
        padding: const EdgeInsets.all(14),
        decoration: BoxDecoration(
          color: color,
          borderRadius: BorderRadius.circular(16),
          border: Border.all(color: border),
        ),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: children),
      );

  Widget _row(String label, String value) => Padding(
        padding: const EdgeInsets.symmetric(vertical: 2),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            SizedBox(width: 108, child: Text(label, style: _muted)),
            Expanded(child: Text(value, style: _white.copyWith(fontSize: 14))),
          ],
        ),
      );

  Widget _heading(IconData icon, Color color, String title, String message) => Column(
        children: [
          Entrance(
            scaleFrom: 0.7,
            duration: const Duration(milliseconds: 500),
            child: ResultBadge(color: color, icon: icon, drawCheck: _confirmed != null),
          ),
          const SizedBox(height: 14),
          Semantics(
            liveRegion: true,
            child: Text(title,
                textAlign: TextAlign.center, style: _white.copyWith(fontSize: 26, fontWeight: FontWeight.w800)),
          ),
          const SizedBox(height: 6),
          Text(message, textAlign: TextAlign.center, style: const TextStyle(color: FacePointColors.supporting)),
        ],
      );

  /// The server's classification, in words. Nothing is worked out on the device.
  Widget _classification(PunchConfirmation c) {
    final late = c.lateMinutes ?? 0;
    final half = c.status == 'Half Day';
    final (title, color, lines) = late > 0 || c.status == 'LATE'
        ? (
            'Late Arrival',
            FacePointColors.warning,
            [
              'Your check-in has been recorded as late.',
              if (late > 0) 'Recorded $late minutes after the scheduled start.',
              if (half) 'Marked as Half Day by the attendance policy.',
            ]
          )
        : half
            ? ('Half Day', FacePointColors.warning, ['Marked as Half Day by the attendance policy.'])
            : c.status == 'PRESENT' && c.lateMinutes == 0
                ? ('On Time', FacePointColors.success, ["You're on time. Have a productive day!"])
                : (
                    c.status ?? 'Attendance status not returned by the server',
                    FacePointColors.cyan,
                    const <String>[]
                  );
    return _card(border: color, [
      Text(title, style: TextStyle(color: color, fontSize: 18, fontWeight: FontWeight.w800)),
      for (final line in lines) Padding(padding: const EdgeInsets.only(top: 4), child: Text(line, style: _white)),
    ]);
  }

  /// The server classifies no departure as early or on time, so neither does the kiosk.
  Widget _departure(PunchConfirmation c) {
    final status = c.status;
    final color = status == 'Half Day' || status == 'Absent' ? FacePointColors.warning : FacePointColors.cyan;
    final worked = c.workedMinutes;
    return _card(border: color, [
      Text('Departure Recorded', style: TextStyle(color: color, fontSize: 18, fontWeight: FontWeight.w800)),
      const SizedBox(height: 4),
      Text(status == null ? "The server did not return the day's attendance." : 'Attendance for the day: $status',
          style: _white),
      if (worked != null) ...[
        const SizedBox(height: 8),
        const Text('Check-in to check-out', style: _muted),
        Text('${worked ~/ 60} h ${worked % 60} min, before break deductions', style: _white),
      ],
      const SizedBox(height: 8),
      const Text('This is not a final payroll result.', style: _muted),
    ]);
  }

  List<Widget> _time(PunchConfirmation c) => [
        _heading(
            Icons.check,
            FacePointColors.success,
            _out ? 'Check-Out Successful!' : 'Check-In Successful!',
            _out
                ? 'Your departure has been recorded successfully.'
                : 'Your attendance has been recorded successfully.'),
        Entrance(
          index: 1,
          child: _card([
            SizedBox(
              width: double.infinity,
              child: Column(
                children: [
                  Text(_out ? 'CHECKED OUT AT' : 'CHECKED IN AT', style: _muted.copyWith(letterSpacing: 2)),
                  FittedBox(
                    child: Text(clockText(c.recordedAt),
                        style: _white.copyWith(fontSize: 52, fontWeight: FontWeight.w800)),
                  ),
                  Text(dateText(c.recordedAt), style: _white.copyWith(fontSize: 16)),
                  const Text('Time from this kiosk\'s clock', style: _muted),
                ],
              ),
            ),
          ]),
        ),
        _out ? _departure(c) : _classification(c),
      ];

  List<Widget> _details(PunchConfirmation c) {
    final r = widget.result!;
    return [
      Entrance(
        index: 2,
        child: _card([
          Row(
            children: [
              const CircleAvatar(
                backgroundColor: FacePointColors.navy,
                child: Icon(Icons.person, color: FacePointColors.cyan),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(r.name, style: _white.copyWith(fontSize: 19, fontWeight: FontWeight.w700)),
                    Text(r.code, style: _muted),
                    if (_out) Text('Checked Out', style: _muted.copyWith(color: FacePointColors.success)),
                  ],
                ),
              ),
            ],
          ),
        ]),
      ),
      Entrance(
        index: 3,
        child: _card([
          if (r.shift.isNotEmpty) _row('Shift', r.shift),
          if (c.shiftCode != null) _row('Counted under', c.shiftCode!),
          _row('Organization', widget.organization),
          _row('Factory', widget.location),
          _row('Kiosk', widget.terminal),
          _row('Reference', c.reference),
        ]),
      ),
      const SizedBox(height: 12),
      Text(
          _out ? 'Your check-out is complete.' : 'Your check-in is complete. You can continue with your scheduled work.',
          textAlign: TextAlign.center,
          style: _muted),
    ];
  }

  /// Every outcome that is not a confirmed check-in.
  Widget _unconfirmed() {
    final r = widget.result;
    final (icon, color, title, message) = switch (r?.status) {
      _ when r == null => (
          Icons.help_outline,
          FacePointColors.warning,
          "We couldn't retrieve your attendance confirmation.",
          'Ask your administrator to check before trying again.'
        ),
      SyncStatus.synced => (
          Icons.help_outline,
          FacePointColors.warning,
          "We couldn't retrieve your attendance confirmation.",
          'Ask your administrator to check before trying again.'
        ),
      // The queue resends by itself, so scanning again would only make a second punch.
      SyncStatus.pending => (
          Icons.cloud_off,
          FacePointColors.blue,
          '${_out ? 'Check-out' : 'Check-in'} not confirmed yet',
          '${r.message}. It is saved on this kiosk and will be sent automatically. Do not scan again.'
        ),
      SyncStatus.flagged => (Icons.flag, FacePointColors.warning, '${_out ? 'Check-out' : 'Check-in'} needs HR review', r.message),
      null => (Icons.close, FacePointColors.error, 'Your $_punch could not be completed.', r.message),
    };
    return Column(
      children: [
        _heading(icon, color, title, message),
        if (r != null && r.name.isNotEmpty) _card([_row('Employee', r.name), _row('Employee ID', r.code)]),
      ],
    );
  }

  @override
  Widget build(BuildContext context) {
    final c = _confirmed;
    final refused = widget.result != null && widget.result!.status == null;
    return Scaffold(
      backgroundColor: FacePointColors.navy,
      body: SafeArea(
        child: LayoutBuilder(
          builder: (context, box) {
            final wide = c != null && box.maxWidth >= 700 && box.maxWidth > box.maxHeight;
            return Center(
              child: ConstrainedBox(
                constraints: BoxConstraints(maxWidth: wide ? 1000 : 520),
                child: Padding(
                  padding: const EdgeInsets.all(16),
                  child: Column(
                    children: [
                      Row(
                        mainAxisAlignment: MainAxisAlignment.center,
                        children: [
                          const FaceMark(size: 28, color: FacePointColors.cyan),
                          const SizedBox(width: 10),
                          Flexible(child: Text('JOY FacePoint · ${widget.organization}', style: _muted)),
                        ],
                      ),
                      if (widget.preview)
                        const Text('Preview: sample data. Nothing was recorded.',
                            textAlign: TextAlign.center,
                            style: TextStyle(color: FacePointColors.warning, fontSize: 12.5)),
                      Expanded(
                        child: Center(
                          child: SingleChildScrollView(
                            child: c == null
                                ? _unconfirmed()
                                : wide
                                    ? Row(
                                        crossAxisAlignment: CrossAxisAlignment.start,
                                        children: [
                                          Expanded(child: Column(children: _time(c))),
                                          const SizedBox(width: 24),
                                          Expanded(child: Column(children: _details(c))),
                                        ],
                                      )
                                    : Column(children: [..._time(c), ..._details(c)]),
                          ),
                        ),
                      ),
                      const SizedBox(height: 8),
                      Text('Returning to kiosk in $_left s', style: _muted),
                      const SizedBox(height: 6),
                      if (refused) ...[
                        FilledButton(onPressed: () => _finish(widget.onRetry), child: const Text('Scan Again')),
                        TextButton(
                          onPressed: () => _finish(widget.onDone),
                          style: TextButton.styleFrom(foregroundColor: Colors.white),
                          child: const Text('Return to Kiosk'),
                        ),
                      ] else
                        FilledButton(onPressed: () => _finish(widget.onDone), child: const Text('Done')),
                    ],
                  ),
                ),
              ),
            );
          },
        ),
      ),
    );
  }
}
