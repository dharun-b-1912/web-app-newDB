import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:joy_facepoint/core/services/registration_service.dart';
import 'package:joy_facepoint/core/services/setup_service.dart';
import 'package:joy_facepoint/ui/shift_policy_screen.dart';
import 'package:joy_facepoint/ui/theme.dart';

final _at = DateTime.utc(2026, 12, 14, 9, 30);

final FactoryAssignment _factory = (
  confirmed: (
    registration: (
      terminalId: 't-1',
      organizationName: 'Sample Factory',
      workLocationName: 'Main Plant',
      serialNumber: 'FP-001',
      assigned: false,
    ),
    at: _at,
    offline: false,
  ),
  location: readWorkLocation(null),
);

Map<String, dynamic> _json({String timing = '22:00:00 - 06:00:00', List<Object>? policies}) => {
      'timezone': 'Asia/Kolkata',
      'date': '2026-12-14',
      'staff': 3,
      'shifts': [
        {'name': 'Night Shift', 'timing': timing, 'employees': 2},
      ],
      'policies': policies ??
          [
            {
              'name': 'Factory Policy',
              'description': 'Shop floor rules',
              'effectiveFrom': '2026-01-01',
              'appliesTo': 'ORGANIZATION',
              'rules': {
                'check_in_rules': {'grace_minutes': 10, 'late_threshold_minutes': 30},
                'overtime_rules': {'enabled': true, 'requires_approval': false},
              },
            },
          ],
    };

Widget app(Widget child) => MaterialApp(
      theme: facePointTheme(),
      builder: (context, c) => MediaQuery(data: MediaQuery.of(context).copyWith(disableAnimations: true), child: c!),
      home: child,
    );

ShiftPolicyScreen screen({
  Future<SetupData> Function()? load,
  Future<void> Function()? onContinue,
  VoidCallback? onLater,
}) =>
    ShiftPolicyScreen(
      load: load ?? () async => (factory: _factory, setup: AttendanceSetup(_json())),
      preview: false,
      onContinue: onContinue ?? () async {},
      onLater: onLater ?? () {},
    );

Future<void> tap(WidgetTester tester, Finder finder) async {
  await tester.ensureVisible(finder);
  await tester.pump();
  await tester.tap(finder, warnIfMissed: false);
  await tester.pumpAndSettle();
}

const _cta = 'Confirm & Continue';

void main() {
  test('a shift that ends before it starts runs overnight', () {
    for (final (timing, overnight) in [
      ('22:00:00 - 06:00:00', true),
      ('10:00 PM - 06:00 AM', true),
      ('09:00 AM - 06:00 PM', false),
      ('12:00 PM - 09:00 PM', false),
      ('', false),
      ('soon - later', false),
    ]) {
      expect(isOvernight(timing), overnight, reason: timing);
    }
  });

  testWidgets('shows rostered shifts, the timezone and the stored policy values', (tester) async {
    await tester.pumpWidget(app(screen()));
    await tester.pumpAndSettle();
    for (final text in [
      'Shift & Policy Setup',
      'Night Shift',
      '22:00:00 - 06:00:00',
      '2 employees',
      'Overnight',
      'Asia/Kolkata',
      'Factory Policy',
      'Grace minutes',
      '10',
      'Requires approval',
      'No',
      'Not available yet',
    ]) {
      expect(find.text(text), findsAtLeastNWidgets(1), reason: text);
    }
    expect(find.byType(Switch), findsNothing);
    expect(find.textContaining('Step '), findsNothing);
    expect(find.text('Break rules'), findsNothing); // not sent, so not invented
  });

  testWidgets('nothing rostered and no policy are said plainly', (tester) async {
    await tester.pumpWidget(app(screen(
        load: () async => (factory: _factory, setup: AttendanceSetup({'staff': 0, 'shifts': [], 'policies': []})))));
    await tester.pumpAndSettle();
    expect(find.text('No shifts are rostered for this factory today.'), findsOneWidget);
    expect(find.text('No active attendance policy is available for this organization.'), findsOneWidget);
    expect(find.text('Not available'), findsAtLeastNWidgets(1));
  });

  testWidgets('review details expands the summary', (tester) async {
    await tester.pumpWidget(app(screen()));
    await tester.pumpAndSettle();
    expect(find.text('Configuration status'), findsNothing);
    await tap(tester, find.text('Review Details'));
    expect(find.text('Configuration status'), findsOneWidget);
  });

  testWidgets('continues once, only if a fresh answer matches', (tester) async {
    var loads = 0, next = 0;
    final gate = Completer<SetupData>();
    await tester.pumpWidget(app(screen(
      load: () => ++loads == 1
          ? Future.value((factory: _factory, setup: AttendanceSetup(_json())))
          : gate.future,
      onContinue: () async => next++,
    )));
    await tester.pumpAndSettle();
    await tester.ensureVisible(find.text(_cta));
    await tester.tap(find.text(_cta));
    await tester.pump();
    await tester.tap(find.byType(FilledButton), warnIfMissed: false);
    expect(loads, 2);
    gate.complete((factory: _factory, setup: AttendanceSetup(_json())));
    await tester.pumpAndSettle();
    expect(next, 1);
  });

  testWidgets('a change on the server is shown instead of continuing', (tester) async {
    var loads = 0, next = 0;
    await tester.pumpWidget(app(screen(
      load: () async => (factory: _factory, setup: AttendanceSetup(_json(policies: ++loads == 1 ? null : []))),
      onContinue: () async => next++,
    )));
    await tester.pumpAndSettle();
    await tap(tester, find.text(_cta));
    expect(find.text('Shifts or policies changed on the server. Review them and confirm again.'), findsOneWidget);
    expect(next, 0);
  });

  testWidgets('a failed load can be retried, and later leaves setup', (tester) async {
    var loads = 0, later = 0;
    await tester.pumpWidget(app(screen(
      load: () async => ++loads == 1
          ? throw const RegistrationError(RegistrationFailure.offline)
          : (factory: _factory, setup: AttendanceSetup(_json())),
      onLater: () => later++,
    )));
    await tester.pumpAndSettle();
    expect(find.text('Unable to load shifts and policies.'), findsOneWidget);
    await tap(tester, find.text('Retry'));
    await tap(tester, find.text('Finish Later'));
    expect(later, 1);
  });

  testWidgets('fits small phones, tablet and landscape, also with large text', (tester) async {
    addTearDown(tester.view.reset);
    tester.view.devicePixelRatio = 1;
    for (final size in const [
      Size(320, 568),
      Size(360, 740),
      Size(393, 852),
      Size(430, 932),
      Size(800, 1280),
      Size(1280, 800),
    ]) {
      for (final scale in [1.0, 1.5]) {
        tester.view.physicalSize = size;
        await tester.pumpWidget(app(MediaQuery(
          data: MediaQueryData(size: size, textScaler: TextScaler.linear(scale), disableAnimations: true),
          child: screen(),
        )));
        await tester.pumpAndSettle();
        expect(tester.takeException(), isNull, reason: '$size x$scale');
        await tester.pumpWidget(const SizedBox());
      }
    }
  });
}
