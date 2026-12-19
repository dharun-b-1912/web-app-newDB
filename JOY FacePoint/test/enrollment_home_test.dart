import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:joy_facepoint/core/services/enrollment_service.dart';
import 'package:joy_facepoint/core/services/registration_service.dart';
import 'package:joy_facepoint/core/services/roster_service.dart';
import 'package:joy_facepoint/ui/enrollment_home_screen.dart';
import 'package:joy_facepoint/ui/theme.dart';

StaffMember _person(String code, String name, EnrollStatus status) =>
    (id: 'id-$code', code: code, name: name, status: status, enrolledAt: null);

Staff _staff([List<StaffMember>? members]) => (
  factory: 'Main Plant',
  device: 'FP-001',
  assigned: false,
  members:
      members ??
      [
        _person('E1', 'Asha Raman', EnrollStatus.enrolled),
        _person('E2', 'Bala Kumar', EnrollStatus.pending),
        _person('E3', 'Chitra Devi', EnrollStatus.withdrawn),
      ],
);

Widget app(Widget child) => MaterialApp(
  theme: facePointTheme(),
  builder: (context, c) => MediaQuery(data: MediaQuery.of(context).copyWith(disableAnimations: true), child: c!),
  home: child,
);

EnrollmentHomeScreen screen({
  Future<Staff> Function()? load,
  Staff? Function()? cached,
  Future<bool> Function(StaffMember, String)? check,
  void Function(StaffMember, String)? onSelected,
  VoidCallback? onDone,
}) => EnrollmentHomeScreen(
  load: load ?? () async => _staff(),
  cached: cached ?? () => null,
  check: check ?? (m, pin) async => m.status == EnrollStatus.enrolled,
  preview: false,
  onSelected: onSelected ?? (_, _) {},
  onDone: onDone ?? () {},
);

/// Tall enough that the lazy list builds every card.
Future<void> show(WidgetTester tester, Widget widget) async {
  tester.view.devicePixelRatio = 1;
  tester.view.physicalSize = const Size(600, 2000);
  addTearDown(tester.view.reset);
  await tester.pumpWidget(widget);
}

Future<void> tap(WidgetTester tester, Finder finder) async {
  await tester.ensureVisible(finder);
  await tester.pump();
  await tester.tap(finder, warnIfMissed: false);
  await tester.pumpAndSettle();
}

Future<void> pin(WidgetTester tester, [String digits = '123456']) async {
  await tester.enterText(find.byKey(const Key('admin-pin')), digits);
  await tester.pump();
  await tap(tester, find.text('Continue'));
}

void main() {
  test('the staff list carries status but no face data', () {
    final roster = Roster.fromJson({
      'organizationId': 'o',
      'organizationName': 'Org',
      'terminalId': 't',
      'serialNumber': 'FP-001',
      'workLocationName': 'Main Plant',
      'assignedEmployeeId': null,
      'employees': [
        {
          'employeeId': 'a',
          'employeeCode': 'E1',
          'displayName': 'Asha',
          'punchPin': '1',
          'shiftName': 'G',
          'shiftTiming': '',
          'modelVersion': 'm',
          'embeddings': [
            [0.1, 0.2],
          ],
        },
      ],
      'assignable': [
        {'employeeId': 'a', 'employeeCode': 'E1', 'displayName': 'Asha', 'enrolledAt': '2026-12-01T05:00:00Z'},
        {'employeeId': 'b', 'employeeCode': 'E2', 'displayName': 'Bala'},
        {'employeeId': 'c', 'employeeCode': 'E3', 'displayName': 'Chitra', 'consentWithdrawn': true},
      ],
    }, DateTime.utc(2026, 12, 14));
    final staff = staffFrom(roster);
    expect(
      [for (final m in staff.members) m.status],
      [EnrollStatus.enrolled, EnrollStatus.pending, EnrollStatus.withdrawn],
    );
    expect(staff.members.first.enrolledAt, DateTime.utc(2026, 12, 1, 5));
    expect(staff.toString(), isNot(contains('0.1')));
  });

  testWidgets('shows counts, people and their status', (tester) async {
    await show(tester, app(screen()));
    await tester.pumpAndSettle();
    for (final text in ['Employee Enrollment', 'Main Plant', 'FP-001', 'Total', 'Asha Raman', 'Before You Enroll']) {
      expect(find.text(text), findsAtLeastNWidgets(1), reason: text);
    }
    expect(find.text('Pending (1)'), findsOneWidget);
    expect(find.text('Enrolled (1)'), findsOneWidget);
    expect(find.text('All (3)'), findsOneWidget);
    expect(find.textContaining('Re-enrollment Required'), findsNothing); // the server has no such state
  });

  testWidgets('searches by name or code and filters by status', (tester) async {
    await show(tester, app(screen()));
    await tester.pumpAndSettle();
    await tester.enterText(find.byKey(const Key('staff-search')), 'bala');
    await tester.pumpAndSettle();
    expect(find.text('Bala Kumar'), findsOneWidget);
    expect(find.text('Asha Raman'), findsNothing);
    await tester.enterText(find.byKey(const Key('staff-search')), 'e3');
    await tester.pumpAndSettle();
    expect(find.text('Chitra Devi'), findsOneWidget);
    await tester.enterText(find.byKey(const Key('staff-search')), 'zzz');
    await tester.pumpAndSettle();
    expect(find.text('No employees match your search.'), findsOneWidget);
    await tap(tester, find.text('Clear search'));
    await tap(tester, find.text('Enrolled (1)'));
    expect(find.text('Asha Raman'), findsOneWidget);
    expect(find.text('Bala Kumar'), findsNothing);
  });

  testWidgets('a pending employee goes on only after the server accepts the PIN', (tester) async {
    final chosen = <String>[];
    var checks = 0;
    await show(tester, 
      app(
        screen(
          check: (m, p) async {
            checks++;
            if (p != '123456') throw const RosterException(403, 'Wrong admin PIN');
            return false;
          },
          onSelected: (m, _) => chosen.add(m.code),
        ),
      ),
    );
    await tester.pumpAndSettle();
    await tap(tester, find.text('Bala Kumar'));
    await pin(tester, '000000');
    expect(find.text('Wrong admin PIN'), findsOneWidget);
    expect(chosen, isEmpty);
    await tap(tester, find.text('Bala Kumar'));
    await pin(tester);
    expect(checks, 2);
    expect(chosen, ['E2']);
  });

  testWidgets('an enrolled employee is re-enrolled only after confirming', (tester) async {
    final chosen = <String>[];
    await show(tester, app(screen(onSelected: (m, _) => chosen.add(m.code))));
    await tester.pumpAndSettle();
    await tap(tester, find.text('Asha Raman'));
    await pin(tester);
    expect(find.text('This employee already has an active face enrollment.'), findsOneWidget);
    await tap(tester, find.text('Cancel'));
    expect(chosen, isEmpty);
    await tap(tester, find.text('Asha Raman'));
    await pin(tester);
    await tap(tester, find.text('Re-enroll'));
    expect(chosen, ['E1']);
  });

  testWidgets('withdrawn consent blocks without asking for a PIN', (tester) async {
    await show(tester, app(screen()));
    await tester.pumpAndSettle();
    await tap(tester, find.text('Chitra Devi'));
    expect(find.byKey(const Key('admin-pin')), findsNothing);
    expect(find.text('Biometric consent is required before enrollment can continue.'), findsOneWidget);
  });

  testWidgets('offline shows the saved list and starts nothing', (tester) async {
    await show(tester, 
      app(screen(load: () async => throw const RegistrationError(RegistrationFailure.offline), cached: () => _staff())),
    );
    await tester.pumpAndSettle();
    expect(find.textContaining('Current enrollment status cannot be confirmed'), findsOneWidget);
    await tap(tester, find.text('Bala Kumar'));
    expect(find.byKey(const Key('admin-pin')), findsNothing);
  });

  testWidgets('a refused device hides the saved list', (tester) async {
    await show(tester, 
      app(
        screen(load: () async => throw const RegistrationError(RegistrationFailure.rejected), cached: () => _staff()),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.text('Asha Raman'), findsNothing);
    expect(find.text('Unable to load employee enrollment information.'), findsOneWidget);
  });

  testWidgets('a failed load can be retried, and the kiosk is reachable', (tester) async {
    var loads = 0, done = 0;
    await show(tester, 
      app(
        screen(
          load: () async => ++loads == 1 ? throw const RegistrationError(RegistrationFailure.server) : _staff(),
          onDone: () => done++,
        ),
      ),
    );
    await tester.pumpAndSettle();
    await tap(tester, find.text('Retry'));
    expect(find.text('Asha Raman'), findsOneWidget);
    await tap(tester, find.text('Go to kiosk'));
    expect(done, 1);
  });

  testWidgets('an empty site says so', (tester) async {
    await show(tester, app(screen(load: () async => _staff([]))));
    await tester.pumpAndSettle();
    expect(find.text('No employees are available for this factory.'), findsOneWidget);
  });

  testWidgets('start new enrollment shows pending people and focuses search', (tester) async {
    await show(tester, app(screen()));
    await tester.pumpAndSettle();
    await tap(tester, find.text('Start New Enrollment'));
    expect(find.text('Asha Raman'), findsNothing);
    expect(tester.widget<TextField>(find.byKey(const Key('staff-search'))).focusNode!.hasFocus, true);
  });

  testWidgets('one eligibility check at a time', (tester) async {
    var checks = 0;
    final gate = Completer<bool>();
    await show(tester, 
      app(
        screen(
          check: (m, p) {
            checks++;
            return gate.future;
          },
        ),
      ),
    );
    await tester.pumpAndSettle();
    await tap(tester, find.text('Bala Kumar'));
    await tester.enterText(find.byKey(const Key('admin-pin')), '123456');
    await tester.pump();
    await tester.tap(find.text('Continue'));
    await tester
        .pumpAndSettle(const Duration(milliseconds: 100), EnginePhase.sendSemanticsUpdate, const Duration(seconds: 1))
        .catchError((_) => 0);
    await tester.tap(find.text('Bala Kumar'), warnIfMissed: false);
    await tester.pump();
    expect(find.byKey(const Key('admin-pin')), findsNothing);
    expect(checks, 1);
    gate.complete(false);
    await tester.pumpAndSettle();
  });

  testWidgets('fits small phones, tablet and landscape, also with large text', (tester) async {
    addTearDown(tester.view.reset);
    tester.view.devicePixelRatio = 1;
    for (final size in const [Size(320, 568), Size(393, 852), Size(800, 1280), Size(1280, 800)]) {
      for (final scale in [1.0, 1.5]) {
        tester.view.physicalSize = size;
        await tester.pumpWidget(
          app(
            MediaQuery(
              data: MediaQueryData(size: size, textScaler: TextScaler.linear(scale), disableAnimations: true),
              child: screen(),
            ),
          ),
        );
        await tester.pumpAndSettle();
        expect(tester.takeException(), isNull, reason: '$size x$scale');
        await tester.pumpWidget(const SizedBox());
      }
    }
  });
}
