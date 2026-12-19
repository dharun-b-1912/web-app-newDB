import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:joy_facepoint/core/models/terminal_models.dart';
import 'package:joy_facepoint/core/services/identity_check.dart';
import 'package:joy_facepoint/core/services/terminal_controller.dart';
import 'package:joy_facepoint/ui/identity_screen.dart';
import 'package:joy_facepoint/ui/theme.dart';

ScopedEmployeeTemplate person(String name, List<double> face, {String model = 'm1'}) => ScopedEmployeeTemplate(
  employeeId: name,
  employeeCode: 'E-$name',
  displayName: name,
  punchPin: '1',
  shiftName: '',
  shiftTiming: '',
  modelVersion: model,
  embeddings: [face],
);

final now = DateTime(2026, 1, 1, 9);
final live = (embedding: [1.0, 0.0], score: 0.9, modelVersion: 'm1', at: now);
final asha = person('Asha', [1.0, 0.0]);

Identification check({List<ScopedEmployeeTemplate>? roster, String? problem, DateTime? at, bool noLiveness = false}) =>
    identify(
      noLiveness ? null : live,
      problem,
      roster ??
          [
            asha,
            person('Ben', [0.0, 1.0]),
          ],
      at ?? now,
    );

Future<void> show(WidgetTester tester, Future<Identification> Function() run, {required List<String> log}) =>
    tester.pumpWidget(
      MaterialApp(
        theme: facePointTheme(),
        builder: (context, c) => MediaQuery(data: MediaQuery.of(context).copyWith(disableAnimations: true), child: c!),
        home: IdentityScreen(
          action: 'Check-In',
          location: 'Main Plant',
          preview: false,
          identify: run,
          onAccepted: () => log.add('accepted'),
          onMismatch: () => log.add('mismatch'),
          onRetry: () => log.add('retry'),
          onCancel: () => log.add('cancel'),
        ),
      ),
    );

Identification outcome(IdentityStatus status, {String? detail}) =>
    (status: status, detail: detail, employee: status == IdentityStatus.accepted ? asha : null, score: 0.9);

void main() {
  test('only one clear match is accepted', () {
    final ok = check();
    expect(ok.status, IdentityStatus.accepted);
    expect(ok.employee!.displayName, 'Asha');
    expect(
      check(
        roster: [
          person('Ben', [0.0, 1.0]),
        ],
      ).status,
      IdentityStatus.rejected,
    );
    expect(
      check(
        roster: [
          asha,
          person('Twin', [1.0, 0.01]),
        ],
      ).status,
      IdentityStatus.ambiguous,
    );
  });

  test('nothing is matched without a fresh liveness pass, a usable roster and a comparable reference', () {
    expect(check(noLiveness: true).status, IdentityStatus.noLiveness);
    expect(check(at: now.add(const Duration(minutes: 1))).status, IdentityStatus.expired);
    expect(check(problem: 'Roster is older than 7 days').status, IdentityStatus.unavailable);
    expect(check(roster: []).status, IdentityStatus.noReference);
    expect(
      check(
        roster: [
          person('Old', [1.0, 0.0], model: 'm0'),
        ],
      ).status,
      IdentityStatus.noReference,
    );
    for (final refused in [
      check(noLiveness: true),
      check(roster: []),
      check(
        roster: [
          person('B', [0.0, 1.0]),
        ],
      ),
    ]) {
      expect(refused.employee, isNull);
    }
  });

  test('a controller with nothing held neither identifies nor records', () async {
    final ctrl = TerminalController();
    expect(ctrl.identifyHeld().status, IdentityStatus.noLiveness);
    final result = await ctrl.recordIdentified(AttendanceAction.checkIn);
    expect(result.message, contains('expired'));
  });

  testWidgets('processing shows no name, and an accepted match moves on once without one', (tester) async {
    final log = <String>[];
    await show(tester, () async => outcome(IdentityStatus.accepted), log: log);
    expect(find.text('Verifying your identity…'), findsOneWidget);
    expect(find.textContaining('not verified by the server'), findsOneWidget);
    await tester.pump();
    await tester.pump();
    expect(find.text('Identity matched on this device.'), findsOneWidget);
    expect(find.textContaining('Asha'), findsNothing);
    await tester.pump(const Duration(seconds: 2));
    expect(log, ['accepted']);
  });

  testWidgets('every other outcome explains itself and stays', (tester) async {
    for (final (status, text) in [
      (IdentityStatus.noLiveness, 'Liveness verification has not been confirmed.'),
      (IdentityStatus.expired, 'Your verification session has expired.'),
      (IdentityStatus.unavailable, 'Identity verification is temporarily unavailable.'),
      (IdentityStatus.noReference, 'An enrolled face reference could not be retrieved.'),
    ]) {
      final log = <String>[];
      await show(tester, () async => outcome(status), log: log);
      await tester.pump();
      await tester.pump(const Duration(seconds: 2));
      expect(find.text(text), findsOneWidget, reason: '$status');
      expect(log, isEmpty);
      await tester.tap(find.text('Scan Again'));
      expect(log, ['retry']);
      await tester.pumpWidget(const SizedBox());
    }
  });

  testWidgets('a face that does not match goes to the mismatch screen, not an inline error', (tester) async {
    for (final status in [IdentityStatus.rejected, IdentityStatus.ambiguous]) {
      final log = <String>[];
      await show(tester, () async => outcome(status), log: log);
      await tester.pump();
      await tester.pump();
      expect(log, ['mismatch'], reason: '$status');
      expect(find.text('Scan Again'), findsNothing);
      await tester.pumpWidget(const SizedBox());
    }
  });

  testWidgets('a service problem is never sent to the mismatch screen', (tester) async {
    final log = <String>[];
    await show(tester, () async => outcome(IdentityStatus.unavailable), log: log);
    await tester.pump();
    await tester.pump();
    expect(log, isNot(contains('mismatch')));
  });

  testWidgets('a failing match is a service problem, and an abandoned screen returns to idle', (tester) async {
    final log = <String>[];
    await show(tester, () async => throw StateError('boom'), log: log);
    await tester.pump();
    await tester.pump();
    expect(find.text('Identity verification is temporarily unavailable.'), findsOneWidget);
    await tester.pump(const Duration(seconds: 46));
    expect(log, ['cancel']);
  });

  testWidgets('fits phones, tablets and landscape', (tester) async {
    addTearDown(tester.view.reset);
    tester.view.devicePixelRatio = 1;
    for (final size in const [Size(320, 568), Size(800, 1280), Size(1280, 800)]) {
      tester.view.physicalSize = size;
      await show(
        tester,
        () async => outcome(IdentityStatus.unavailable, detail: 'Roster is older than 7 days'),
        log: [],
      );
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 300));
      expect(tester.takeException(), isNull, reason: '$size');
      await tester.pumpWidget(const SizedBox());
    }
  });
}
