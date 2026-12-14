import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:joy_facepoint/core/services/enrollment_service.dart';
import 'package:joy_facepoint/core/services/roster_service.dart';
import 'package:joy_facepoint/ui/enrollment_success_screen.dart';
import 'package:joy_facepoint/ui/theme.dart';

const StaffMember _member = (id: 'e1', code: 'E1', name: 'Asha Raman', status: EnrollStatus.pending, enrolledAt: null);
const _heading = 'Enrollment Successful!';

Eligibility _answer({bool enrolled = true}) => eligibilityFrom({
  'enrolled': enrolled,
  'department': 'Assembly',
  'consentRecordedAt': '2026-12-14T09:30:00Z',
  'checkedAt': '2026-12-20T00:00:00Z',
});

Widget app(Widget child) => MaterialApp(
  theme: facePointTheme(),
  builder: (context, c) => MediaQuery(data: MediaQuery.of(context).copyWith(disableAnimations: true), child: c!),
  home: child,
);

EnrollmentSuccessScreen screen({Future<Eligibility> Function()? verify, VoidCallback? onHome}) =>
    EnrollmentSuccessScreen(
      member: _member,
      factory: 'Main Plant',
      organization: 'Joy Org',
      device: 'Gate 1',
      verify: verify ?? () async => _answer(),
      preview: false,
      onHome: onHome ?? () {},
      onDone: () {},
    );

Future<void> show(WidgetTester tester, Widget widget) async {
  tester.view.devicePixelRatio = 1;
  tester.view.physicalSize = const Size(600, 2600);
  addTearDown(tester.view.reset);
  await tester.pumpWidget(widget);
  await tester.pumpAndSettle();
}

void main() {
  testWidgets('no success is shown until the server answers', (tester) async {
    final gate = Completer<Eligibility>();
    await tester.pumpWidget(app(screen(verify: () => gate.future)));
    await tester.pump();
    expect(find.text('Confirming enrollment status…'), findsOneWidget);
    expect(find.text(_heading), findsNothing);
    gate.complete(_answer());
    await tester.pumpAndSettle();
    expect(find.text(_heading), findsOneWidget);
  });

  testWidgets('a confirmed enrollment shows the server\'s details and time', (tester) async {
    await show(tester, app(screen()));
    final at = DateTime.utc(2026, 12, 14, 9, 30).toLocal();
    for (final text in [
      'Asha Raman',
      'E1',
      'Assembly',
      'Joy Org',
      'Main Plant',
      'Gate 1',
      'Enrolled',
      '${dateText(at)}, ${clockText(at)}',
      'What happens next?',
    ]) {
      expect(find.text(text), findsOneWidget, reason: text);
    }
    expect(find.byType(BackButton), findsNothing);
    expect(find.textContaining('reference'), findsNothing);
  });

  testWidgets('an unconfirmed or refused check shows no success and no details', (tester) async {
    for (final (verify, text) in <(Future<Eligibility> Function(), String)>[
      (() async => _answer(enrolled: false), 'couldn\'t retrieve the enrollment confirmation'),
      (() async => throw const RosterException(0, 'x'), 'Unable to retrieve the latest enrollment status'),
      (() async => throw const RosterException(401, 'x'), 'no longer authorized'),
    ]) {
      await show(tester, app(screen(verify: verify)));
      expect(find.textContaining(text), findsOneWidget, reason: text);
      expect(find.text(_heading), findsNothing);
      expect(find.text('Asha Raman'), findsNothing);
      expect(find.text('Retry'), findsOneWidget);
      await tester.pumpWidget(const SizedBox());
    }
  });

  testWidgets('retry asks again, and both buttons lead to enrollment home', (tester) async {
    var asks = 0, home = 0;
    await show(
      tester,
      app(
        screen(verify: () async => ++asks == 1 ? throw const RosterException(0, 'x') : _answer(), onHome: () => home++),
      ),
    );
    await tester.tap(find.text('Retry'));
    await tester.pumpAndSettle();
    for (final label in ['Back to Enrollment Home', 'Enroll Another Employee']) {
      await tester.ensureVisible(find.text(label));
      await tester.tap(find.text(label));
    }
    expect([asks, home], [2, 2]);
  });

  testWidgets('fits small phones, tablet and landscape, also with large text', (tester) async {
    addTearDown(tester.view.reset);
    tester.view.devicePixelRatio = 1;
    for (final size in const [Size(320, 568), Size(800, 1280), Size(1280, 800)]) {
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
