import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:joy_facepoint/core/models/terminal_models.dart';
import 'package:joy_facepoint/ui/check_in_success_screen.dart';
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
      home: CheckInSuccessScreen(
        result: result,
        organization: 'Org One',
        location: 'Plant A',
        terminal: 'KIOSK-1',
        onDone: onDone ?? () {},
        onRetry: onRetry ?? () {},
      ),
    ));

void main() {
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
          home: CheckInSuccessScreen(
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
