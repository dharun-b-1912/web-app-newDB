import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:joy_facepoint/core/models/terminal_models.dart';
import 'package:joy_facepoint/core/services/camera_check.dart';
import 'package:joy_facepoint/ui/kiosk_home_screen.dart';
import 'package:joy_facepoint/ui/result_screen.dart';
import 'package:joy_facepoint/ui/scan_screen.dart';
import 'package:joy_facepoint/ui/theme.dart';

Widget app(Widget child) => MaterialApp(theme: facePointTheme(), home: child);

KioskHomeScreen home({
  String? problem,
  Future<void> Function(AttendanceAction)? onStart,
  Future<CameraStatus> Function()? checkCamera,
  CameraStatus? camera,
  bool online = true,
  bool? serverReachable = true,
  bool preview = false,
  VoidCallback? onAdmin,
}) => KioskHomeScreen(
  organization: 'Sample Factory Private Limited',
  location: 'Main Plant, Gate 01',
  terminal: 'T-001',
  online: online,
  serverReachable: serverReachable,
  lastSync: DateTime(2026, 4, 30, 18),
  now: DateTime(2026, 5, 1, 9),
  pendingCount: 3,
  problem: problem,
  camera: camera,
  preview: preview,
  checkCamera: checkCamera ?? () async => CameraStatus.ready,
  onStart: onStart ?? (_) async {},
  onAdmin: onAdmin ?? () {},
);

Future<void> tap(WidgetTester tester, Finder finder) async {
  await tester.ensureVisible(finder);
  await tester.pump();
  await tester.tap(finder, warnIfMissed: false);
  await tester.pump(const Duration(milliseconds: 300));
}

bool canStart(WidgetTester tester) => tester
    .widget<FilledButton>(find.ancestor(of: find.text('Start Face Scan'), matching: find.byType(FilledButton)))
    .enabled;

ResultScreen result(ScanResult r, VoidCallback onDone) =>
    ResultScreen(result: r, location: 'Main Plant, Gate 01', onDone: onDone);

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
  testWidgets('idle shows the site, time and status, and no employee', (tester) async {
    await tester.pumpWidget(app(home()));
    for (final text in [
      'Ready to Scan',
      '09:00 AM',
      'Fri, 1 May 2026',
      'Sample Factory Private Limited',
      'Main Plant, Gate 01',
      'Backend connected',
      'Powered by JOY PeopleHR',
    ]) {
      expect(find.textContaining(text), findsOneWidget, reason: text);
    }
    expect(find.textContaining('3 waiting to sync'), findsOneWidget);
    expect(find.text('Break Start'), findsNothing);
    expect(find.textContaining('detected'), findsNothing);
  });

  testWidgets('a direction is chosen first, then one scan opens', (tester) async {
    final started = <AttendanceAction>[];
    final gate = Completer<CameraStatus>();
    await tester.pumpWidget(app(home(checkCamera: () => gate.future, onStart: (a) async => started.add(a))));
    expect(canStart(tester), false);
    await tap(tester, find.text('Check-Out'));
    expect(canStart(tester), true);
    await tap(tester, find.text('Start Face Scan'));
    await tap(tester, find.byType(FilledButton));
    expect(started, isEmpty);
    gate.complete(CameraStatus.ready);
    await tester.pump(const Duration(milliseconds: 300));
    expect(started, [AttendanceAction.checkOut]);
    expect(canStart(tester), false, reason: 'the next person chooses again');
  });

  testWidgets('a camera problem is shown and no scan opens', (tester) async {
    for (final (status, text) in [
      (CameraStatus.denied, 'Camera access is required'),
      (CameraStatus.failed, 'Camera is currently unavailable'),
    ]) {
      var starts = 0;
      await tester.pumpWidget(app(home(checkCamera: () async => status, onStart: (_) async => starts++)));
      await tap(tester, find.text('Check-In'));
      await tap(tester, find.text('Start Face Scan'));
      expect(find.textContaining(text), findsOneWidget);
      expect(starts, 0);
      await tester.pumpWidget(const SizedBox());
    }
  });

  testWidgets('a terminal that cannot match says why and takes no scan', (tester) async {
    await tester.pumpWidget(app(home(problem: 'This kiosk has not been assigned to a factory.')));
    expect(find.text('This kiosk has not been assigned to a factory.'), findsOneWidget);
    expect(find.text('Ready to Scan'), findsNothing);
    await tap(tester, find.text('Check-In'));
    expect(canStart(tester), false);
  });

  testWidgets('no network and no server are told apart, and scanning stays', (tester) async {
    for (final (online, server, text) in [(false, true, 'No network'), (true, false, 'Backend unavailable')]) {
      await tester.pumpWidget(app(home(online: online, serverReachable: server)));
      expect(find.text(text), findsOneWidget);
      expect(find.text('Backend connected'), findsNothing);
      expect(find.textContaining('confirmed only when the server accepts'), findsOneWidget);
      await tap(tester, find.text('Check-In'));
      expect(canStart(tester), true);
      await tester.pumpWidget(const SizedBox());
    }
    await tester.pumpWidget(app(home(serverReachable: null)));
    expect(find.text('Backend not checked'), findsOneWidget);
  });

  testWidgets('preview mode is labelled and admin access is reachable', (tester) async {
    var opened = 0;
    await tester.pumpWidget(app(home(preview: true, onAdmin: () => opened++)));
    expect(find.textContaining('Preview'), findsOneWidget);
    await tap(tester, find.text('Admin access'));
    expect(opened, 1);
  });

  testWidgets('fits kiosk screens without scrolling and phones without overflow', (tester) async {
    addTearDown(tester.view.reset);
    tester.view.devicePixelRatio = 1;
    for (final (size, fits) in const [
      (Size(800, 1280), true),
      (Size(1280, 800), true),
      (Size(393, 852), false),
      (Size(320, 568), false),
    ]) {
      tester.view.physicalSize = size;
      await tester.pumpWidget(app(home(problem: 'No roster yet', online: false)));
      await tester.pump(const Duration(milliseconds: 600));
      expect(tester.takeException(), isNull, reason: '$size');
      if (fits) {
        final position = tester.state<ScrollableState>(find.byType(Scrollable)).position;
        expect(position.maxScrollExtent, 0, reason: '$size scrolls');
      }
      await tester.pumpWidget(const SizedBox());
    }
  });

  testWidgets('scan screen disables capture while a frame is being checked', (tester) async {
    var captures = 0;
    Widget scan(bool busy) => app(
      ScanScreen(
        action: AttendanceAction.checkIn,
        camera: const ColoredBox(color: Colors.black),
        busy: busy,
        onCapture: () => captures++,
        onClose: () {},
      ),
    );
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
      await tester.pumpWidget(
        app(
          ResultScreen(
            result: ScanResult.refused(AttendanceAction.checkIn, 'why', DateTime(2026), refusal: entry.key),
            location: 'Gate',
            onDone: () {},
            onRetry: () => retries++,
          ),
        ),
      );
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
        ScanScreen(
          action: AttendanceAction.checkIn,
          camera: const SizedBox(),
          busy: false,
          onCapture: () {},
          onClose: () {},
        ),
        result(accepted, () {}),
      ]) {
        await tester.pumpWidget(app(screen));
        expect(tester.takeException(), isNull, reason: '${screen.runtimeType} at $size');
        await tester.pumpWidget(const SizedBox());
      }
    }
  });
}
