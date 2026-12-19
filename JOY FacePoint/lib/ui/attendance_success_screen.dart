import 'dart:async';

import 'package:flutter/material.dart';

import '../core/models/terminal_models.dart';
import 'brand.dart';
import 'motion.dart';
import 'theme.dart';

/// Where a recorded result is shown. Only the server's own late result leads to the late arrival screen.
String attendanceRoute(ScanResult r) => switch (r.action) {
      AttendanceAction.checkIn =>
        r.status == SyncStatus.synced && (r.confirmation?.late ?? false) ? '/late-arrival' : '/check-in-success',
      AttendanceAction.checkOut =>
        r.status == SyncStatus.synced && (r.confirmation?.early ?? false) ? '/early-departure' : '/check-out-success',
      AttendanceAction.breakStart => '/break-started',
      AttendanceAction.breakEnd => '/break-ended',
    };

/// Screens 21 to 26, routes `/check-in-success`, `/late-arrival`, `/check-out-success`, `/early-departure`,
/// `/break-started` and `/break-ended`.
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

  AttendanceAction get _action => widget.result?.action ?? widget.action;
  bool get _out => _action == AttendanceAction.checkOut;
  bool get _starting => _action == AttendanceAction.breakStart;
  bool get _ending => _action == AttendanceAction.breakEnd;
  bool get _break => _starting || _ending;

  /// Only the server can say the employee is working again.
  /// A late check-in is still a recorded one; it only changes what is said about it.
  bool get _late => _action == AttendanceAction.checkIn && (_confirmed?.late ?? false);

  bool get _early => _out && (_confirmed?.early ?? false);

  bool get _backAtWork => _ending && _confirmed?.workState == 'WORKING';

  ({String title, String message, String time, String footer}) get _words => switch (_action) {
        AttendanceAction.checkOut => (
            title: 'Check-Out Successful!',
            message: 'Your departure has been recorded successfully.',
            time: _early ? 'ACTUAL CHECK-OUT' : 'CHECKED OUT AT',
            footer: 'Your check-out is complete.',
          ),
        AttendanceAction.breakStart => (
            title: 'Break Started',
            message: 'Your break has been successfully recorded.',
            time: 'BREAK START TIME',
            footer: 'Your break stays active after this screen closes.',
          ),
        AttendanceAction.breakEnd => (
            title: 'Break Ended',
            message: 'Your break has been successfully recorded.',
            time: 'BREAK END TIME',
            footer: 'Your break is complete.',
          ),
        AttendanceAction.checkIn => (
            title: 'Check-In Successful!',
            message: 'Your attendance has been recorded successfully.',
            time: _late ? 'ACTUAL CHECK-IN' : 'CHECKED IN AT',
            footer: 'Your check-in is complete. You can continue with your scheduled work.',
          ),
      };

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
  static const _muted = TextStyle(color: FacePointColors.darkSecondaryText, fontSize: 13);

  Widget _card(List<Widget> children, {Color border = Colors.white12, Color color = FacePointColors.darkSurface}) =>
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
          Text(message, textAlign: TextAlign.center, style: const TextStyle(color: FacePointColors.darkSecondaryText)),
        ],
      );

  /// The late result, in the server's numbers. The shift start and any grace period are not in its answer.
  Widget _lateArrival(PunchConfirmation c) {
    final minutes = c.lateMinutes ?? 0;
    return Semantics(
      liveRegion: true,
      child: _card(border: FacePointColors.warning, [
        _statusLine(Icons.schedule, FacePointColors.warning, 'Late Arrival'),
        const SizedBox(height: 4),
        const Text('Your check-in was recorded as late under the applicable attendance policy.', style: _white),
        if (minutes > 0) ...[
          const SizedBox(height: 8),
          Text('$minutes min',
              style: const TextStyle(color: FacePointColors.warning, fontSize: 36, fontWeight: FontWeight.w800)),
          Text('Recorded $minutes minutes after the scheduled start.', style: _muted),
        ],
        if (c.status == 'Half Day') const Text('Marked as Half Day by the attendance policy.', style: _white),
      ]),
    );
  }

  /// The early result, in the server's number. The shift end, grace period and any approval are not in its answer.
  Widget _earlyDeparture(PunchConfirmation c) {
    final minutes = c.earlyExitMinutes!;
    return Semantics(
      liveRegion: true,
      child: _card(border: FacePointColors.warning, [
        _statusLine(Icons.schedule, FacePointColors.warning, 'Early Departure'),
        const SizedBox(height: 4),
        const Text('Your check-out was recorded before the scheduled shift end.', style: _white),
        const SizedBox(height: 8),
        Text('$minutes min',
            style: const TextStyle(color: FacePointColors.warning, fontSize: 36, fontWeight: FontWeight.w800)),
        Text('Recorded $minutes minutes before the scheduled end.', style: _muted),
      ]),
    );
  }

  /// The server's classification, in words. Nothing is worked out on the device.
  Widget _classification(PunchConfirmation c) {
    final (title, color, lines) = c.status == 'Half Day'
        ? ('Half Day', FacePointColors.warning, ['Marked as Half Day by the attendance policy.'])
        : c.status == 'PRESENT' && c.lateMinutes == 0
            ? ('On Time', FacePointColors.success, ["You're on time. Have a productive day!"])
            : (c.status ?? 'Attendance status not returned by the server', FacePointColors.aiCyan, const <String>[]);
    return _card(border: color, [
      Text(title, style: TextStyle(color: color, fontSize: 18, fontWeight: FontWeight.w800)),
      for (final line in lines) Padding(padding: const EdgeInsets.only(top: 4), child: Text(line, style: _white)),
    ]);
  }

  /// The server classifies no departure as early or on time, so neither does the kiosk.
  Widget _departure(PunchConfirmation c) {
    final status = c.status;
    final color = status == 'Half Day' || status == 'Absent' ? FacePointColors.warning : FacePointColors.aiCyan;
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

  Widget _onBreak(PunchConfirmation c) => _card(border: FacePointColors.success, [
        const Row(
          children: [
            Icon(Icons.coffee, color: FacePointColors.success),
            SizedBox(width: 8),
            Text('On Break',
                style: TextStyle(color: FacePointColors.success, fontSize: 18, fontWeight: FontWeight.w800)),
          ],
        ),
        const SizedBox(height: 4),
        const Text('Your break is currently active.', style: _white),
        if (c.breakType != null) Text('Break type: ${c.breakType}', style: _white),
      ]);

  static String _duration(int minutes) {
    String count(int n, String unit) => '$n $unit${n == 1 ? '' : 's'}';
    final hours = minutes ~/ 60, rest = minutes % 60;
    return [if (hours > 0) count(hours, 'hour'), if (rest > 0 || hours == 0) count(rest, 'minute')].join(' ');
  }

  /// The duration is the server's; the kiosk does not subtract one time from another.
  Widget _breakSummary(PunchConfirmation c) {
    final end = c.recordedAt.toLocal();
    final start = c.breakStartedAt?.toLocal();
    final minutes = c.durationMinutes;
    return _card([
      if (start != null)
        _row('Break started',
            dateText(start) == dateText(end) ? clockText(start) : '${clockText(start)}, ${dateText(start)}'),
      _row('Break ended', clockText(end)),
      if (minutes != null) _row('Actual duration', _duration(minutes)),
      if (c.breakType != null) _row('Break type', c.breakType!),
    ]);
  }

  Widget _policy(PunchConfirmation c) {
    final (icon, color, title, message) = switch (c.exceededLimit) {
      true => (
          Icons.warning_amber,
          FacePointColors.warning,
          'Break Duration Exceeded',
          'Your break exceeded the applicable allowed duration.'
        ),
      false => (
          Icons.check_circle,
          FacePointColors.success,
          'Within Break Policy',
          'Your break was within the applicable duration.'
        ),
      null => (Icons.info_outline, FacePointColors.aiCyan, 'Break Recorded', null),
    };
    return _card(border: color, [
      _statusLine(icon, color, title),
      if (message != null) Padding(padding: const EdgeInsets.only(top: 4), child: Text(message, style: _white)),
    ]);
  }

  Widget _statusLine(IconData icon, Color color, String title) => Row(
        children: [
          Icon(icon, color: color),
          const SizedBox(width: 8),
          Expanded(child: Text(title, style: TextStyle(color: color, fontSize: 18, fontWeight: FontWeight.w800))),
        ],
      );

  List<Widget> _body(PunchConfirmation c) => switch (_action) {
        AttendanceAction.checkIn => _late ? const [] : [_classification(c)],
        AttendanceAction.checkOut => [_departure(c)],
        AttendanceAction.breakStart => [_onBreak(c)],
        AttendanceAction.breakEnd => [
            Entrance(index: 2, child: _breakSummary(c)),
            Entrance(index: 3, child: _policy(c)),
            Entrance(
              index: 4,
              child: _card([
                _statusLine(
                    _backAtWork ? Icons.work_outline : Icons.check,
                    _backAtWork ? FacePointColors.success : FacePointColors.aiCyan,
                    _backAtWork ? 'Back to Work' : 'Break End Recorded'),
              ]),
            ),
          ],
      };

  List<Widget> _time(PunchConfirmation c) => [
        _heading(Icons.check, FacePointColors.success, _words.title, _words.message),
        if (_ending) _identity(),
        if (_late) _lateArrival(c),
        if (_early) _earlyDeparture(c),
        Entrance(
          index: 1,
          child: _card([
            SizedBox(
              width: double.infinity,
              child: Column(
                children: [
                  Text(_words.time, style: _muted.copyWith(letterSpacing: 2)),
                  FittedBox(
                    child: Text(clockText(c.recordedAt.toLocal()),
                        style: _white.copyWith(fontSize: 52, fontWeight: FontWeight.w800)),
                  ),
                  Text(dateText(c.recordedAt.toLocal()), style: _white.copyWith(fontSize: 16)),
                  // A punch keeps the kiosk's time; a break service would stamp its own.
                  if (!_break) const Text('Time from this kiosk\'s clock', style: _muted),
                ],
              ),
            ),
          ]),
        ),
      ];

  Widget _identity() => Entrance(
        index: 1,
        child: _card([
          Row(
            children: [
              const CircleAvatar(
                backgroundColor: FacePointColors.darkBackground,
                child: Icon(Icons.person, color: FacePointColors.aiCyan),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(widget.result!.name, style: _white.copyWith(fontSize: 19, fontWeight: FontWeight.w700)),
                    Text(widget.result!.code, style: _muted),
                    if (_out || _starting || _backAtWork)
                      Text(_out ? 'Checked Out' : (_starting ? 'On Break' : 'Back to Work'),
                          style: _muted.copyWith(color: FacePointColors.success)),
                  ],
                ),
              ),
            ],
          ),
        ]),
      );

  List<Widget> _details(PunchConfirmation c) {
    final r = widget.result!;
    return [
      // A finished break names the employee at the top instead, above its longer summary.
      if (!_ending) _identity(),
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
      Text(_words.footer, textAlign: TextAlign.center, style: _muted),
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
      // Breaks have no server route, so nothing will send them later.
      SyncStatus.pending when _break => (
          Icons.cloud_off,
          FacePointColors.information,
          _ending ? 'Break end not confirmed' : 'Break not confirmed',
          '${r.message}. It is only saved on this kiosk.'
        ),
      // The queue resends by itself, so scanning again would only make a second punch.
      SyncStatus.pending => (
          Icons.cloud_off,
          FacePointColors.information,
          '${_out ? 'Check-out' : 'Check-in'} not confirmed yet',
          '${r.message}. It is saved on this kiosk and will be sent automatically. Do not scan again.'
        ),
      SyncStatus.flagged => (
          Icons.flag,
          FacePointColors.warning,
          '${_break ? 'Break' : (_out ? 'Check-out' : 'Check-in')} needs HR review',
          r.message
        ),
      null => (
          Icons.close,
          FacePointColors.error,
          _break
              ? 'Your break could not be ${_ending ? 'ended' : 'started'}.'
              : 'Your ${_out ? 'check-out' : 'check-in'} could not be completed.',
          r.message
        ),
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
    return KioskScaffold(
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
                          const FaceMark(size: 28, color: FacePointColors.aiCyan),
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
                                          // The break summary sits with the details, not under the time.
                                          Expanded(child: Column(children: [..._time(c), if (!_ending) ..._body(c)])),
                                          const SizedBox(width: 24),
                                          Expanded(child: Column(children: [if (_ending) ..._body(c), ..._details(c)])),
                                        ],
                                      )
                                    : Column(children: [..._time(c), ..._body(c), ..._details(c)]),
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
