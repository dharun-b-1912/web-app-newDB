import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:joy_facepoint/core/models/terminal_models.dart';
import 'package:joy_facepoint/ui/attendance_success_screen.dart';
import 'package:joy_facepoint/ui/theme.dart';

final at = DateTime(2026, 12, 14, 9, 42);

ScanResult checkIn({
  SyncStatus? status = SyncStatus.synced,
  String? outcome = 'PRESENT',
  int? late = 0,
  bool confirmed = true,
  String message = 'Accepted by the server',
}) =>
    ScanResult(
      action: AttendanceAction.checkIn,
      status: status,
      message: message,
      at: at,
      name: 'Asha R',
      code: 'EMP-7',
      shift: 'General 09:00 AM - 06:00 PM',
      confirmation: confirmed
          ? PunchConfirmation(reference: 'punch-123', recordedAt: at, status: outcome, lateMinutes: late, shiftCode: 'GEN-01')
          : null,
    );

Future<void> show(
  WidgetTester tester,
  ScanResult? result, {
  VoidCallback? onDone,
  VoidCallback? onRetry,
}) =>
    tester.pumpWidget(MaterialApp(
      theme: facePointTheme(),
      builder: (context, c) => MediaQuery(data: MediaQuery.of(context).copyWith(disableAnimations: true), child: c!),
      home: AttendanceSuccessScreen(
        result: result,
        organization: 'Org One',
        location: 'Plant A',
        terminal: 'KIOSK-1',
        onDone: onDone ?? () {},
        onRetry: onRetry ?? () {},
      ),
    ));

ScanResult checkOut({
  SyncStatus? status = SyncStatus.synced,
  String? outcome = 'PRESENT',
  int? worked = 510,
  int? early,
  bool confirmed = true,
}) =>
    ScanResult(
      action: AttendanceAction.checkOut,
      status: status,
      message: 'Accepted by the server',
      at: at,
      name: 'Asha R',
      code: 'EMP-7',
      shift: 'Night 10:00 PM - 06:00 AM',
      confirmation: confirmed
          ? PunchConfirmation(
              reference: 'punch-456', recordedAt: at, status: outcome, workedMinutes: worked, earlyExitMinutes: early)
          : null,
    );

ScanResult breakStart({SyncStatus? status = SyncStatus.synced, String? type = 'Lunch', bool confirmed = true}) =>
    ScanResult(
      action: AttendanceAction.breakStart,
      status: status,
      message: 'Server does not support breaks',
      at: at,
      name: 'Asha R',
      code: 'EMP-7',
      shift: 'General 09:00 AM - 06:00 PM',
      confirmation: confirmed ? PunchConfirmation(reference: 'break-1', recordedAt: at, breakType: type) : null,
    );

ScanResult breakEnd({
  SyncStatus? status = SyncStatus.synced,
  bool confirmed = true,
  DateTime? started,
  DateTime? ended,
  int? minutes = 33,
  bool? exceeded = false,
  String? work = 'WORKING',
}) =>
    ScanResult(
      action: AttendanceAction.breakEnd,
      status: status,
      message: 'Server does not support breaks',
      at: at,
      name: 'Asha R',
      code: 'EMP-7',
      shift: 'General 09:00 AM - 06:00 PM',
      confirmation: confirmed
          ? PunchConfirmation(
              reference: 'break-2',
              recordedAt: ended ?? at,
              breakStartedAt: started,
              durationMinutes: minutes,
              exceededLimit: exceeded,
              workState: work,
              breakType: 'Lunch')
          : null,
    );

void main() {
  testWidgets('a confirmed break end shows the server times, duration, policy and state', (tester) async {
    final from = at.subtract(const Duration(minutes: 33));
    await show(tester, breakEnd(started: from));
    for (final text in [
      'Break Ended',
      'Your break has been successfully recorded.',
      'BREAK END TIME',
      'Break started',
      clockText(from),
      'Break ended',
      'Actual duration',
      '33 minutes',
      'Lunch',
      'Within Break Policy',
      'General 09:00 AM - 06:00 PM',
      'break-2',
    ]) {
      expect(find.text(text), findsOneWidget, reason: text);
    }
    expect(find.text(clockText(at)), findsNWidgets(2), reason: 'hero time and summary row');
    expect(find.text('Back to Work'), findsNWidgets(2), reason: 'status card and employee card');
    expect(find.textContaining('kiosk\'s clock'), findsNothing);
    expect(find.textContaining('paid'), findsNothing);
    expect(find.textContaining('End Break'), findsNothing);
  });

  testWidgets('a break end names the employee at the top, and beside the summary in landscape', (tester) async {
    double top(String text) => tester.getTopLeft(find.text(text)).dy;
    await show(tester, breakEnd());
    expect(top('Asha R'), lessThan(top('BREAK END TIME')));

    await tester.pumpWidget(const SizedBox());
    tester.view.physicalSize = const Size(1280, 800);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    await show(tester, breakEnd());
    expect(top('Asha R'), lessThan(top('BREAK END TIME')));
    expect(tester.getTopLeft(find.text('Actual duration')).dx, greaterThan(640));
  });

  testWidgets('the policy result is only ever the server\'s', (tester) async {
    await show(tester, breakEnd(minutes: 72, exceeded: true));
    expect(find.text('1 hour 12 minutes'), findsOneWidget);
    expect(find.text('Break Duration Exceeded'), findsOneWidget);
    expect(find.text('Within Break Policy'), findsNothing);

    await tester.pumpWidget(const SizedBox());
    await show(tester, breakEnd(exceeded: null, minutes: null, work: null));
    expect(find.text('Break Recorded'), findsOneWidget);
    expect(find.text('Break End Recorded'), findsOneWidget);
    expect(find.text('Actual duration'), findsNothing);
    expect(find.text('Break started'), findsNothing);
    expect(find.text('Back to Work'), findsNothing);
    expect(find.text('Within Break Policy'), findsNothing);
  });

  testWidgets('server UTC times are shown locally, with dates across midnight', (tester) async {
    final from = DateTime(2026, 12, 13, 23, 50).toUtc();
    final to = DateTime(2026, 12, 14, 0, 20).toUtc();
    await show(tester, breakEnd(started: from, ended: to, minutes: 30));
    expect(find.text('${clockText(from.toLocal())}, ${dateText(from.toLocal())}'), findsOneWidget);
    expect(find.text(clockText(to.toLocal())), findsNWidgets(2));
    expect(find.text('30 minutes'), findsOneWidget);
  });

  testWidgets('an unconfirmed break end is never shown as ended', (tester) async {
    for (final (status, title) in [
      (SyncStatus.pending, 'Break end not confirmed'),
      (SyncStatus.flagged, 'Break needs HR review'),
      (null, 'Your break could not be ended.'),
    ]) {
      await tester.pumpWidget(const SizedBox());
      await show(tester, breakEnd(status: status, confirmed: false));
      expect(find.text(title), findsOneWidget, reason: title);
      expect(find.text('Break Ended'), findsNothing);
      expect(find.text('Back to Work'), findsNothing);
      expect(find.textContaining('sent automatically'), findsNothing);
    }
  });

  testWidgets('a confirmed break shows its start, type and active status, with no countdown', (tester) async {
    await show(tester, breakStart());
    for (final text in [
      'Break Started',
      'Your break has been successfully recorded.',
      'BREAK START TIME',
      clockText(at),
      dateText(at),
      'Your break is currently active.',
      'Break type: Lunch',
      'Asha R',
      'General 09:00 AM - 06:00 PM',
      'break-1',
    ]) {
      expect(find.text(text), findsOneWidget, reason: text);
    }
    expect(find.text('On Break'), findsNWidgets(2));
    expect(find.textContaining('remaining'), findsNothing);
    expect(find.textContaining('kiosk\'s clock'), findsNothing);
    expect(find.textContaining('End Break'), findsNothing);
  });

  testWidgets('a break without a type shows no invented one', (tester) async {
    await show(tester, breakStart(type: null));
    expect(find.text('Break Started'), findsOneWidget);
    expect(find.textContaining('Break type'), findsNothing);
  });

  testWidgets('an unconfirmed break is never shown as active, nor promised to sync', (tester) async {
    for (final (result, title) in [
      (breakStart(confirmed: false), "We couldn't retrieve your attendance confirmation."),
      (breakStart(status: SyncStatus.pending, confirmed: false), 'Break not confirmed'),
      (breakStart(status: SyncStatus.flagged, confirmed: false), 'Break needs HR review'),
      (breakStart(status: null, confirmed: false), 'Your break could not be started.'),
    ]) {
      await show(tester, result);
      expect(find.text(title), findsOneWidget, reason: title);
      expect(find.text('Break Started'), findsNothing, reason: title);
      expect(find.text('On Break'), findsNothing, reason: title);
      expect(find.textContaining('sent automatically'), findsNothing, reason: title);
      await tester.pumpWidget(const SizedBox());
    }
  });

  testWidgets('a confirmed check-out shows the recorded time, shift and day summary', (tester) async {
    await show(tester, checkOut());
    for (final text in [
      'Check-Out Successful!',
      'Your departure has been recorded successfully.',
      'CHECKED OUT AT',
      clockText(at),
      dateText(at),
      'Departure Recorded',
      'Attendance for the day: PRESENT',
      '8 h 30 min, before break deductions',
      'Asha R',
      'Checked Out',
      'Night 10:00 PM - 06:00 AM',
      'punch-456',
    ]) {
      expect(find.text(text), findsOneWidget, reason: text);
    }
    // The server classifies neither, so the kiosk does not either.
    expect(find.textContaining('Early'), findsNothing);
    expect(find.textContaining('On-Time'), findsNothing);
    expect(find.text('On Time'), findsNothing);
  });

  testWidgets('a check-out without a day summary is still recorded, with nothing invented', (tester) async {
    await show(tester, checkOut(outcome: null, worked: null));
    expect(find.text('Check-Out Successful!'), findsOneWidget);
    expect(find.text("The server did not return the day's attendance."), findsOneWidget);
    expect(find.textContaining('before break deductions'), findsNothing);
  });

  testWidgets('an unconfirmed check-out is never successful', (tester) async {
    for (final (result, title) in [
      (checkOut(confirmed: false), "We couldn't retrieve your attendance confirmation."),
      (checkOut(status: SyncStatus.pending, confirmed: false), 'Check-out not confirmed yet'),
      (checkOut(status: SyncStatus.flagged, confirmed: false), 'Check-out needs HR review'),
      (checkOut(status: null, confirmed: false), 'Your check-out could not be completed.'),
    ]) {
      await show(tester, result);
      expect(find.text(title), findsOneWidget, reason: title);
      expect(find.text('Check-Out Successful!'), findsNothing, reason: title);
      expect(find.text('CHECKED OUT AT'), findsNothing, reason: title);
      await tester.pumpWidget(const SizedBox());
    }
  });

  testWidgets('a confirmed check-in shows the recorded time, person, shift and reference', (tester) async {
    await show(tester, checkIn());
    for (final text in [
      'Check-In Successful!',
      'Your attendance has been recorded successfully.',
      'CHECKED IN AT',
      clockText(at),
      dateText(at),
      'On Time',
      'Asha R',
      'EMP-7',
      'General 09:00 AM - 06:00 PM',
      'GEN-01',
      'Plant A',
      'Org One',
      'punch-123',
    ]) {
      expect(find.text(text), findsWidgets, reason: text);
    }
  });

  testWidgets('a late arrival is still a recorded check-in', (tester) async {
    await show(tester, checkIn(outcome: 'LATE', late: 12));
    expect(find.text('Check-In Successful!'), findsOneWidget);
    expect(find.text('Late Arrival'), findsOneWidget);
    expect(find.text('Recorded 12 minutes after the scheduled start.'), findsOneWidget);
    expect(find.text('On Time'), findsNothing);
  });

  testWidgets('a late check-in is a success, with the late result above the time and nothing invented',
      (tester) async {
    await show(tester, checkIn(outcome: 'LATE', late: 18));
    for (final text in [
      'Check-In Successful!',
      'Your attendance has been recorded successfully.',
      'Late Arrival',
      'Your check-in was recorded as late under the applicable attendance policy.',
      '18 min',
      'Recorded 18 minutes after the scheduled start.',
      'ACTUAL CHECK-IN',
      "Time from this kiosk's clock",
    ]) {
      expect(find.text(text), findsOneWidget, reason: text);
    }
    for (final text in ['On Time', 'CHECKED IN AT', 'Scheduled start', 'Grace', 'Approved']) {
      expect(find.textContaining(text), findsNothing, reason: text);
    }
    expect(tester.getTopLeft(find.text('Late Arrival')).dy, lessThan(tester.getTopLeft(find.text('ACTUAL CHECK-IN')).dy));
  });

  testWidgets('a late result without minutes shows no number', (tester) async {
    await show(tester, checkIn(outcome: 'LATE', late: null));
    expect(find.text('Late Arrival'), findsOneWidget);
    expect(find.textContaining('min'), findsNothing);
    expect(find.textContaining('Recorded'), findsNothing);
  });

  testWidgets('an early check-out is a success, with the early result above the time and nothing invented',
      (tester) async {
    await show(tester, checkOut(early: 48));
    for (final text in [
      'Check-Out Successful!',
      'Your departure has been recorded successfully.',
      'Early Departure',
      'Your check-out was recorded before the scheduled shift end.',
      '48 min',
      'Recorded 48 minutes before the scheduled end.',
      'ACTUAL CHECK-OUT',
      "Time from this kiosk's clock",
      'Departure Recorded',
    ]) {
      expect(find.text(text), findsOneWidget, reason: text);
    }
    for (final text in ['CHECKED OUT AT', 'Approved', 'Pending', 'Rejected', 'Grace', 'Scheduled shift']) {
      expect(find.textContaining(text), findsNothing, reason: text);
    }
    expect(tester.getTopLeft(find.text('Early Departure')).dy,
        lessThan(tester.getTopLeft(find.text('ACTUAL CHECK-OUT')).dy));
  });

  testWidgets('a check-out with no early minutes is the ordinary one', (tester) async {
    await show(tester, checkOut(early: 0));
    expect(find.text('Early Departure'), findsNothing);
    expect(find.text('CHECKED OUT AT'), findsOneWidget);
  });

  test('only a confirmed early check-out goes to the early departure screen', () {
    expect(attendanceRoute(checkOut(early: 48)), '/early-departure');
    expect(attendanceRoute(checkOut(early: 0)), '/check-out-success');
    expect(attendanceRoute(checkOut(early: null)), '/check-out-success');
    expect(attendanceRoute(checkOut(early: 48, confirmed: false)), '/check-out-success');
    expect(attendanceRoute(checkOut(early: 48, status: SyncStatus.pending)), '/check-out-success');
  });

  test('only a confirmed late check-in goes to the late arrival screen', () {
    expect(attendanceRoute(checkIn(outcome: 'LATE', late: 18)), '/late-arrival');
    expect(attendanceRoute(checkIn(outcome: 'Half Day', late: 40)), '/late-arrival');
    expect(attendanceRoute(checkIn(outcome: 'PRESENT', late: 0)), '/check-in-success');
    expect(attendanceRoute(checkIn(outcome: null, late: null)), '/check-in-success');
    expect(attendanceRoute(checkIn(outcome: 'LATE', late: 18, confirmed: false)), '/check-in-success');
    expect(attendanceRoute(checkIn(status: SyncStatus.pending, outcome: 'LATE', late: 18)), '/check-in-success');
    expect(attendanceRoute(checkOut()), '/check-out-success');
    expect(attendanceRoute(breakStart()), '/break-started');
    expect(attendanceRoute(breakEnd()), '/break-ended');
  });

  testWidgets('a half day and a missing status are never called on time', (tester) async {
    await show(tester, checkIn(outcome: 'Half Day', late: 40));
    expect(find.text('Marked as Half Day by the attendance policy.'), findsOneWidget);
    expect(find.text('On Time'), findsNothing);
    await tester.pumpWidget(const SizedBox());
    await show(tester, checkIn(outcome: null, late: null));
    expect(find.text('Attendance status not returned by the server'), findsOneWidget);
    expect(find.text('On Time'), findsNothing);
  });

  testWidgets('without a server confirmation nothing looks successful', (tester) async {
    for (final (result, title) in [
      (null, "We couldn't retrieve your attendance confirmation."),
      (checkIn(confirmed: false), "We couldn't retrieve your attendance confirmation."),
      (checkIn(status: SyncStatus.pending, confirmed: false), 'Check-in not confirmed yet'),
      (checkIn(status: SyncStatus.flagged, confirmed: false), 'Check-in needs HR review'),
      (checkIn(status: null, confirmed: false), 'Your check-in could not be completed.'),
    ]) {
      await show(tester, result);
      expect(find.text(title), findsOneWidget, reason: title);
      expect(find.text('Check-In Successful!'), findsNothing, reason: title);
      expect(find.text('CHECKED IN AT'), findsNothing, reason: title);
      expect(find.text('punch-123'), findsNothing, reason: title);
      await tester.pumpWidget(const SizedBox());
    }
  });

  testWidgets('a refused check-in offers another scan', (tester) async {
    var retries = 0;
    await show(tester, checkIn(status: null, confirmed: false, message: 'The verification has expired.'),
        onRetry: () => retries++);
    expect(find.text('The verification has expired.'), findsOneWidget);
    await tester.tap(find.text('Scan Again'));
    expect(retries, 1);
  });

  testWidgets('returns to the kiosk on its own, once', (tester) async {
    var done = 0;
    await show(tester, checkIn(), onDone: () => done++);
    expect(find.text('Returning to kiosk in 10 s'), findsOneWidget);
    await tester.pump(const Duration(seconds: 1));
    expect(find.text('Returning to kiosk in 9 s'), findsOneWidget);
    await tester.pump(const Duration(seconds: 9));
    await tester.pump(const Duration(seconds: 30));
    expect(done, 1);
  });

  testWidgets('Done returns early and the countdown does not fire again', (tester) async {
    var done = 0;
    await show(tester, checkIn(), onDone: () => done++);
    await tester.ensureVisible(find.text('Done'));
    await tester.tap(find.text('Done'));
    await tester.pump(const Duration(seconds: 30));
    expect(done, 1);
  });

  testWidgets('leaving the app stops the countdown and coming back returns to the kiosk', (tester) async {
    var done = 0;
    await show(tester, checkIn(), onDone: () => done++);
    for (final state in [AppLifecycleState.inactive, AppLifecycleState.hidden, AppLifecycleState.paused]) {
      tester.binding.handleAppLifecycleStateChanged(state);
    }
    await tester.pump(const Duration(seconds: 30));
    expect(done, 0);
    for (final state in [AppLifecycleState.hidden, AppLifecycleState.inactive, AppLifecycleState.resumed]) {
      tester.binding.handleAppLifecycleStateChanged(state);
    }
    expect(done, 1);
  });

  testWidgets('a passing loss of focus does not end the screen', (tester) async {
    var done = 0;
    await show(tester, checkIn(), onDone: () => done++);
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.inactive);
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
    expect(done, 0);
    await tester.pump(const Duration(seconds: 10));
    expect(done, 1);
  });

  testWidgets('fits phones, tablets and landscape, also with large text', (tester) async {
    addTearDown(tester.view.reset);
    tester.view.devicePixelRatio = 1;
    for (final size in const [Size(320, 568), Size(393, 852), Size(800, 1280), Size(1280, 800)]) {
      for (final scale in [1.0, 1.5]) {
        tester.view.physicalSize = size;
        await tester.pumpWidget(MaterialApp(
          theme: facePointTheme(),
          builder: (context, c) => MediaQuery(
              data: MediaQuery.of(context).copyWith(disableAnimations: true, textScaler: TextScaler.linear(scale)),
              child: c!),
          home: AttendanceSuccessScreen(
            result: checkIn(outcome: 'LATE', late: 12),
            organization: 'Org One',
            location: 'Plant A',
            terminal: 'KIOSK-1',
            onDone: () {},
            onRetry: () {},
          ),
        ));
        expect(tester.takeException(), isNull, reason: '$size x$scale');
        await tester.pumpWidget(const SizedBox());
      }
    }
  });
}
