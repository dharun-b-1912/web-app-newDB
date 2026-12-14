import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:joy_facepoint/core/services/enrollment_service.dart';
import 'package:joy_facepoint/core/services/roster_service.dart';
import 'package:joy_facepoint/ui/employee_verification_screen.dart';
import 'package:joy_facepoint/ui/theme.dart';

const StaffMember _member = (id: 'e1', code: 'E1', name: 'Asha Raman', status: EnrollStatus.pending, enrolledAt: null);

Eligibility _answer({bool enrolled = false}) => eligibilityFrom({
  'ok': true,
  'enrolled': enrolled,
  'department': 'Assembly',
  'designation': 'Operator',
  'employmentStatus': 'ACTIVE',
  'consentRecordedAt': enrolled ? '2026-11-02T05:00:00Z' : null,
  'checkedAt': '2026-12-14T09:30:00Z',
});

Widget app(Widget child) => MaterialApp(
  theme: facePointTheme(),
  builder: (context, c) => MediaQuery(data: MediaQuery.of(context).copyWith(disableAnimations: true), child: c!),
  home: child,
);

EmployeeVerificationScreen screen({
  Future<Eligibility> Function()? verify,
  VoidCallback? onContinue,
  VoidCallback? onDone,
}) => EmployeeVerificationScreen(
  member: _member,
  factory: 'Main Plant',
  verify: verify ?? () async => _answer(),
  preview: false,
  onContinue: onContinue ?? () {},
  onDone: onDone ?? () {},
);

Future<void> show(WidgetTester tester, Widget widget) async {
  tester.view.devicePixelRatio = 1;
  tester.view.physicalSize = const Size(600, 2400);
  addTearDown(tester.view.reset);
  await tester.pumpWidget(widget);
  await tester.pumpAndSettle();
}

Future<void> tap(WidgetTester tester, Finder finder) async {
  await tester.ensureVisible(finder);
  await tester.pump();
  await tester.tap(finder, warnIfMissed: false);
  await tester.pumpAndSettle();
}

const _cta = 'Continue to Enrollment Preparation';
const _complete = 'Employee Verification Complete';

bool enabled(WidgetTester tester) =>
    tester.widget<FilledButton>(find.ancestor(of: find.text(_cta), matching: find.byType(FilledButton))).onPressed !=
    null;

void main() {
  testWidgets('shows the server record and waits for the identity check', (tester) async {
    await show(tester, app(screen()));
    for (final text in ['Verify Employee', 'Asha Raman', 'E1', 'Assembly', 'Operator', 'Active', 'Main Plant']) {
      expect(find.text(text), findsAtLeastNWidgets(1), reason: text);
    }
    expect(find.text('This employee does not currently have an active face enrollment.'), findsOneWidget);
    expect(find.text('Not recorded yet'), findsOneWidget);
    expect(tester.widget<CheckboxListTile>(find.byType(CheckboxListTile)).value, false);
    expect(find.text(_complete), findsNothing);
    expect(enabled(tester), false);

    await tap(tester, find.byType(CheckboxListTile));
    expect(find.text(_complete), findsOneWidget);
    expect(enabled(tester), true);
    expect(find.textContaining('face matched'), findsNothing);
  });

  testWidgets('continues once, only after asking the server again', (tester) async {
    var asks = 0, next = 0;
    final gate = Completer<Eligibility>();
    await show(
      tester,
      app(screen(verify: () => ++asks == 1 ? Future.value(_answer()) : gate.future, onContinue: () => next++)),
    );
    await tap(tester, find.byType(CheckboxListTile));
    await tester.ensureVisible(find.text(_cta));
    await tester.tap(find.text(_cta));
    await tester.pump();
    await tester.tap(find.byType(FilledButton).last, warnIfMissed: false);
    expect((asks, next), (2, 0));
    gate.complete(_answer());
    await tester.pumpAndSettle();
    expect(next, 1);
  });

  testWidgets('a status change on the server stops and clears the confirmation', (tester) async {
    var asks = 0, next = 0;
    await show(
      tester,
      app(
        screen(
          verify: () async => _answer(enrolled: ++asks > 1),
          onContinue: () => next++,
        ),
      ),
    );
    await tap(tester, find.byType(CheckboxListTile));
    await tap(tester, find.text(_cta));
    expect(find.textContaining('changed on the server'), findsOneWidget);
    expect(tester.widget<CheckboxListTile>(find.byType(CheckboxListTile)).value, false);
    expect(next, 0);
  });

  testWidgets('an enrolled employee is told the template will be replaced', (tester) async {
    await show(tester, app(screen(verify: () async => _answer(enrolled: true))));
    expect(find.textContaining('replaces the current face template'), findsOneWidget);
    expect(find.text('Recorded'), findsOneWidget);
  });

  testWidgets('each server refusal is explained and blocks', (tester) async {
    for (final (status, message, shown) in [
      (403, 'This employee withdrew face consent', 'Biometric consent has been withdrawn.'),
      (403, 'Employee is not assigned to this terminal', 'inactive or not assigned to this factory'),
      (401, 'Terminal token rejected', 'no longer authorized'),
      (0, 'Could not reach the server', 'the server is unavailable'),
    ]) {
      await show(tester, app(screen(verify: () async => throw RosterException(status, message))));
      expect(find.textContaining(shown), findsOneWidget, reason: shown);
      expect(find.byType(CheckboxListTile), findsNothing);
      expect(find.text(_complete), findsNothing);
      await tester.pumpWidget(const SizedBox());
    }
  });

  testWidgets('retry asks again', (tester) async {
    var asks = 0;
    await show(tester, app(screen(verify: () async => ++asks == 1 ? throw const RosterException(0, '') : _answer())));
    await tap(tester, find.text('Retry'));
    expect(find.text('Assembly'), findsOneWidget);
  });

  testWidgets('the consent notice can be read, and changing employee goes back', (tester) async {
    await show(
      tester,
      app(
        Builder(
          builder: (context) => TextButton(
            onPressed: () => Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => screen())),
            child: const Text('open'),
          ),
        ),
      ),
    );
    await tap(tester, find.text('open'));
    await tap(tester, find.text('Review Consent'));
    expect(find.textContaining('I agree that my employer'), findsOneWidget);
    await tap(tester, find.text('Close'));
    await tap(tester, find.text('Change Employee'));
    expect(find.text('open'), findsOneWidget);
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
