import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:joy_facepoint/core/models/terminal_models.dart';
import 'package:joy_facepoint/ui/kiosk_home_screen.dart';
import 'package:joy_facepoint/ui/result_screen.dart';
import 'package:joy_facepoint/ui/scan_screen.dart';
import 'package:joy_facepoint/ui/theme.dart';

Widget app(Widget child) => MaterialApp(theme: facePointTheme(), home: child);

KioskHomeScreen home({String? problem, void Function(AttendanceAction)? onAction, bool preview = false}) =>
    KioskHomeScreen(
      organization: 'Sample Factory Private Limited',
      location: 'Main Plant, Gate 01',
      online: true,
      now: DateTime(2026, 5, 1, 9),
      todayCount: 128,
      pendingCount: 3,
      problem: problem,
      preview: preview,
      onAction: onAction ?? (_) {},
      onAdmin: () {},
    );

ResultScreen result(ScanResult r, VoidCallback onDone) => ResultScreen(result: r, location: 'Main Plant, Gate 01', onDone: onDone);

final accepted = ScanResult(
  action: AttendanceAction.checkIn,
  status: SyncStatus.synced,
  message: 'Accepted by the server',
  at: DateTime(2026, 5, 1, 9, 2),
  name: 'Ramesh Kumar',
  code: 'EMP10234',
  shift: 'General 09:00 - 18:00',
);

void main() {
  testWidgets('home shows four actions and keeps breaks off until the server takes them', (tester) async {
    AttendanceAction? tapped;
    await tester.pumpWidget(app(home(onAction: (a) => tapped = a)));
    expect(find.text('09:00 AM'), findsOneWidget);
    expect(find.text('Fri, 1 May 2026'), findsOneWidget);
    await tester.tap(find.text('Start Break'), warnIfMissed: false);
    expect(tapped, isNull);
    expect(find.text('Breaks are not available yet'), findsOneWidget);
    await tester.tap(find.text('Check-Out'));
    expect(tapped, AttendanceAction.checkOut);
  });

  testWidgets('a terminal that cannot match says why and takes no scan', (tester) async {
    var taps = 0;
    await tester.pumpWidget(app(home(problem: 'No roster yet', onAction: (_) => taps++)));
    expect(find.text('No roster yet'), findsOneWidget);
    await tester.tap(find.text('Check-In'), warnIfMissed: false);
    expect(taps, 0);
  });

  testWidgets('preview mode is always labelled', (tester) async {
    await tester.pumpWidget(app(home(preview: true)));
    expect(find.textContaining('Preview'), findsOneWidget);
  });

  testWidgets('scan screen disables capture while a frame is being checked', (tester) async {
    var captures = 0;
    Widget scan(bool busy) => app(ScanScreen(
          action: AttendanceAction.checkIn,
          camera: const ColoredBox(color: Colors.black),
          busy: busy,
          onCapture: () => captures++,
          onClose: () {},
        ));
    await tester.pumpWidget(scan(false));
    await tester.tap(find.byKey(const Key('capture')));
    await tester.pumpWidget(scan(true));
    await tester.tap(find.byKey(const Key('capture')), warnIfMissed: false);
    expect(captures, 1);
    expect(find.text('Verifying Identity...'), findsOneWidget);
  });

  testWidgets('a confirmed check-in closes by itself after 5 seconds', (tester) async {
    var done = 0;
    await tester.pumpWidget(app(result(accepted, () => done++)));
    expect(find.text('Check-In Successful'), findsOneWidget);
    expect(find.text('Ramesh Kumar'), findsOneWidget);
    expect(find.text('09:02 AM'), findsOneWidget);
    await tester.pump(const Duration(seconds: 6));
    expect(done, 1);
  });

  testWidgets('offline, flagged and refused results stay until dismissed', (tester) async {
    final cases = {
      'Attendance Saved (Offline)': accepted.withStatus(SyncStatus.pending, 'Queued offline'),
      'Needs HR review': accepted.withStatus(SyncStatus.flagged, 'Stored, but not linked to an employee'),
      'Not recorded': ScanResult.refused(AttendanceAction.checkIn, 'Unknown face', DateTime(2026)),
    };
    for (final entry in cases.entries) {
      var done = 0;
      await tester.pumpWidget(app(result(entry.value, () => done++)));
      expect(find.text(entry.key), findsOneWidget);
      expect(find.textContaining('Successful'), findsNothing);
      await tester.pump(const Duration(seconds: 6));
      expect(done, 0);
      await tester.pumpWidget(const SizedBox());
    }
  });

  testWidgets('each refusal has its own screen with a way to retry', (tester) async {
    const titles = {
      Refusal.unknownFace: 'Face Not Recognized',
      Refusal.liveness: 'Liveness Check Failed',
      Refusal.quality: 'Camera Quality Issue',
      Refusal.other: 'Not recorded',
    };
    for (final entry in titles.entries) {
      var retries = 0;
      await tester.pumpWidget(app(ResultScreen(
        result: ScanResult.refused(AttendanceAction.checkIn, 'why', DateTime(2026), refusal: entry.key),
        location: 'Gate',
        onDone: () {},
        onRetry: () => retries++,
      )));
      expect(find.text(entry.value), findsOneWidget);
      await tester.tap(find.text('Retry Face Scan'));
      expect(retries, 1);
      await tester.pumpWidget(const SizedBox());
    }
  });

  testWidgets('screens fit small phones and a landscape kiosk', (tester) async {
    addTearDown(tester.view.reset);
    tester.view.devicePixelRatio = 1;
    for (final size in const [Size(320, 568), Size(393, 852), Size(1280, 800)]) {
      tester.view.physicalSize = size;
      for (final screen in [
        home(problem: 'Roster is older than 7 days: connect and sync', preview: true),
        ScanScreen(action: AttendanceAction.checkIn, camera: const SizedBox(), busy: false, onCapture: () {}, onClose: () {}),
        result(accepted, () {}),
      ]) {
        await tester.pumpWidget(app(screen));
        expect(tester.takeException(), isNull, reason: '${screen.runtimeType} at $size');
        await tester.pumpWidget(const SizedBox());
      }
    }
  });
}
