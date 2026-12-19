import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:joy_facepoint/core/models/terminal_models.dart';
import 'package:joy_facepoint/core/services/identity_check.dart';
import 'package:joy_facepoint/core/services/terminal_controller.dart';
import 'package:joy_facepoint/ui/theme.dart';
import 'package:joy_facepoint/ui/verification_success_screen.dart';

OfflineAttendanceEvent event(String employee, AttendanceAction action, DateTime at) => OfflineAttendanceEvent(
  eventId: 'x',
  monotonicSeq: 1,
  organizationId: 'o',
  terminalId: 't',
  employeeId: employee,
  employeeCode: 'E',
  employeeName: 'N',
  punchPin: '1',
  action: action,
  capturedAtIso: at.toUtc().toIso8601String(),
  similarityScore: 1,
  livenessScore: 1,
  modelVersion: 'm1',
  isOfflineCaptured: false,
  confidenceLevel: 'x',
  payloadSignature: 's',
  syncStatus: SyncStatus.synced,
  syncNote: '',
);

const VerifiedPerson asha = (
  name: 'Asha',
  code: 'E-1',
  shift: 'General 09:00 - 18:00',
  earlier: null,
  remaining: Duration(seconds: 25),
);

Future<void> show(
  WidgetTester tester, {
  VerifiedPerson? person = asha,
  Future<ScanResult> Function()? record,
  required List<String> log,
}) => tester.pumpWidget(
  MaterialApp(
    theme: facePointTheme(),
    builder: (context, c) => MediaQuery(data: MediaQuery.of(context).copyWith(disableAnimations: true), child: c!),
    home: VerificationSuccessScreen(
      action: AttendanceAction.checkIn,
      organization: 'Org',
      location: 'Main Plant',
      terminal: 'FP-1',
      preview: false,
      person: person,
      record: () {
        log.add('record');
        return record?.call() ?? Future.value(ScanResult.refused(AttendanceAction.checkIn, 'r', DateTime(2026)));
      },
      onRecorded: (_) => log.add('result'),
      onRetry: () => log.add('retry'),
      onCancel: () => log.add('cancel'),
    ),
  ),
);

void main() {
  test('only this person, today, on this terminal counts as already recorded', () {
    final now = DateTime(2026, 1, 2, 12);
    final events = [
      event('a', AttendanceAction.checkIn, DateTime(2026, 1, 1, 9)),
      event('b', AttendanceAction.checkIn, DateTime(2026, 1, 2, 8)),
      event('a', AttendanceAction.checkOut, DateTime(2026, 1, 2, 11)),
      event('a', AttendanceAction.checkIn, DateTime(2026, 1, 2, 9)),
    ];
    expect(lastToday(events, 'a', now)!.action, AttendanceAction.checkOut);
    expect(lastToday(events, 'c', now), isNull);
  });

  test('a controller with nobody identified shows nobody', () {
    expect(TerminalController().verifiedPerson(DateTime.now()), isNull);
  });

  testWidgets('shows who was matched and records only when asked, once', (tester) async {
    final log = <String>[];
    final gate = Completer<ScanResult>();
    await show(tester, log: log, record: () => gate.future);
    for (final text in ['Welcome, Asha', 'E-1', 'General 09:00 - 18:00', 'Main Plant', 'FP-1', 'Org']) {
      expect(find.text(text), findsOneWidget, reason: text);
    }
    expect(find.textContaining('not verified by the server'), findsOneWidget);
    expect(find.textContaining('cannot see your attendance status'), findsOneWidget);
    await tester.pump(const Duration(seconds: 2));
    expect(log, isEmpty);
    await tester.tap(find.text('Continue to Check-In'));
    await tester.pump();
    await tester.tap(find.byType(FilledButton), warnIfMissed: false);
    expect(log, ['record']);
    gate.complete(ScanResult.refused(AttendanceAction.checkIn, 'r', DateTime(2026)));
    await tester.pump();
    expect(log, ['record', 'result']);
    await tester.pumpWidget(const SizedBox());
  });

  testWidgets('a punch already made here today is pointed out', (tester) async {
    await show(
      tester,
      log: [],
      person: (name: 'Asha', code: 'E-1', shift: '', earlier: 'Check-In at 09:02', remaining: asha.remaining),
    );
    expect(find.text('Already on this terminal today: Check-In at 09:02'), findsOneWidget);
    await tester.pumpWidget(const SizedBox());
  });

  testWidgets('expiry hides the person, then the kiosk returns to idle', (tester) async {
    final log = <String>[];
    await show(tester, log: log);
    await tester.pump(const Duration(seconds: 26));
    expect(find.text('Your verification session has expired.'), findsOneWidget);
    expect(find.textContaining('Asha'), findsNothing);
    expect(find.textContaining('Continue to'), findsNothing);
    await tester.tap(find.text('Scan Again'));
    expect(log, ['retry']);
    await tester.pump(const Duration(seconds: 46));
    expect(log, ['retry', 'cancel']);
  });

  testWidgets('nobody identified, or a failed submission, never shows success', (tester) async {
    final log = <String>[];
    await show(tester, log: log, person: null);
    expect(find.text('Identity verification could not be confirmed.'), findsOneWidget);
    expect(find.textContaining('Continue to'), findsNothing);
    await tester.pumpWidget(const SizedBox());
    await show(tester, log: log, record: () async => throw StateError('db'));
    await tester.tap(find.text('Continue to Check-In'));
    await tester.pump();
    expect(find.text('Unable to continue attendance processing.'), findsOneWidget);
    expect(find.textContaining('Asha'), findsNothing);
    expect(log.contains('result'), false);
    await tester.pumpWidget(const SizedBox());
  });

  testWidgets('fits phones, tablets and landscape', (tester) async {
    addTearDown(tester.view.reset);
    tester.view.devicePixelRatio = 1;
    for (final size in const [Size(320, 568), Size(800, 1280), Size(1280, 800)]) {
      tester.view.physicalSize = size;
      await show(tester, log: []);
      await tester.pump(const Duration(milliseconds: 300));
      expect(tester.takeException(), isNull, reason: '$size');
      await tester.pumpWidget(const SizedBox());
    }
  });
}
