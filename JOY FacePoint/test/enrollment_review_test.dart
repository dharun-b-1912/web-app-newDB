import 'dart:async';
import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:joy_facepoint/core/services/enrollment_service.dart';
import 'package:joy_facepoint/core/services/roster_service.dart';
import 'package:joy_facepoint/ui/enrollment_review_screen.dart';
import 'package:joy_facepoint/ui/face_capture_screen.dart';
import 'package:joy_facepoint/ui/theme.dart';

const StaffMember _member = (id: 'e1', code: 'E1', name: 'Asha Raman', status: EnrollStatus.pending, enrolledAt: null);

final _png = base64Decode(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
);

FaceCapture _capture(double n) =>
    (embedding: [n], modelVersion: 'm1', photo: _png, takenAt: DateTime(2026, 12, 14, 9, 30));

Widget app(Widget child) => MaterialApp(
  theme: facePointTheme(),
  builder: (context, c) => MediaQuery(data: MediaQuery.of(context).copyWith(disableAnimations: true), child: c!),
  home: child,
);

EnrollmentReviewScreen screen({
  int captures = 3,
  Future<Eligibility> Function()? verify,
  Future<void> Function(List<FaceCapture>)? submit,
  VoidCallback? onSubmitted,
}) => EnrollmentReviewScreen(
  member: _member,
  factory: 'Main Plant',
  organization: 'Joy Org',
  captures: [for (var i = 0; i < captures; i++) _capture(i.toDouble())],
  verify: verify ?? () async => eligibilityFrom({'department': 'Assembly', 'checkedAt': '2026-12-14T09:30:00Z'}),
  submit: submit ?? (_) async {},
  preview: false,
  onSubmitted: onSubmitted ?? () {},
  onDone: () {},
);

Future<void> show(WidgetTester tester, Widget widget) async {
  tester.view.devicePixelRatio = 1;
  tester.view.physicalSize = const Size(600, 3000);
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

const _submit = 'Submit Enrollment';

bool enabled(WidgetTester tester) =>
    tester.widget<FilledButton>(find.ancestor(of: find.text(_submit), matching: find.byType(FilledButton))).onPressed !=
    null;

Future<void> confirm(WidgetTester tester) async {
  await tap(tester, find.text(_submit));
  await tap(tester, find.text('Submit'));
}

void main() {
  test('enrollment sends three templates and needs the server to say ok', () async {
    Map<String, dynamic>? sent;
    await submitEnrollment(
      (body) async {
        sent = body;
        return {'ok': true};
      },
      employeeId: 'e1',
      adminPin: '1234',
      templates: [
        [1.0],
        [0.9],
        [0.8],
      ],
      modelVersion: 'm1',
      consentNotice: 'I agree',
    );
    expect(
      [sent!['action'], sent!['employeeId'], sent!['adminPin'], sent!['modelVersion']],
      ['enroll', 'e1', '1234', 'm1'],
    );
    expect((sent!['embeddings'] as List).length, 3);
    expect(sent!['consentNoticeHash'], matches(r'^[0-9a-f]{64}$'));
    await expectLater(
      submitEnrollment(
        (_) async => {},
        employeeId: 'e1',
        adminPin: '1',
        templates: [],
        modelVersion: 'm1',
        consentNotice: 'x',
      ),
      throwsA(isA<RosterException>()),
    );
  });

  testWidgets('shows the employee, the three captures and what is not done', (tester) async {
    await show(tester, app(screen()));
    for (final text in [
      'Review Enrollment',
      'Asha Raman',
      'Assembly',
      'Front View',
      'Left View',
      'Right View',
      'Not sent yet',
      'Joy Org',
    ]) {
      expect(find.textContaining(text), findsAtLeastNWidgets(1), reason: text);
    }
    expect(find.byType(Image), findsNWidgets(3));
    expect(find.textContaining('Validated'), findsNothing);
    expect(enabled(tester), true);
  });

  testWidgets('missing captures block submission', (tester) async {
    await show(tester, app(screen(captures: 1)));
    expect(find.textContaining('Required face capture is missing'), findsOneWidget);
    expect(enabled(tester), false);
  });

  testWidgets('a refused check blocks submission and can be retried', (tester) async {
    var asks = 0;
    await show(
      tester,
      app(
        screen(
          verify: () async {
            if (++asks == 1) throw const RosterException(0, 'offline');
            return eligibilityFrom({'checkedAt': '2026-12-14T09:30:00Z'});
          },
        ),
      ),
    );
    expect(find.textContaining('server is unavailable'), findsOneWidget);
    expect(find.text(_submit), findsNothing);
    await tap(tester, find.text('Retry'));
    expect(enabled(tester), true);
  });

  testWidgets('submits once after confirmation and moves on only on success', (tester) async {
    final gate = Completer<void>();
    var sent = 0, moved = 0;
    await show(
      tester,
      app(
        screen(
          submit: (c) {
            sent++;
            expect(c.length, 3);
            return gate.future;
          },
          onSubmitted: () => moved++,
        ),
      ),
    );
    await tap(tester, find.text(_submit));
    expect(sent, 0);
    await tester.tap(find.text('Submit'));
    await tester.pump();
    await tester.pump(const Duration(seconds: 1));
    expect(find.text('Submitting enrollment…'), findsOneWidget);
    await tester.tap(find.byType(FilledButton).last, warnIfMissed: false);
    expect([sent, moved], [1, 0]);
    gate.complete();
    await tester.pump(); // stays busy until the app replaces the screen
    expect([sent, moved], [1, 1]);
  });

  testWidgets('a failed submission stays, says why and can retry when safe', (tester) async {
    for (final (error, text, again) in [
      (const RosterException(0, 'x'), 'Unable to connect', true),
      (const RosterException(409, 'This face is already enrolled for another employee'), 'already enrolled', true),
      (const RosterException(401, 'x'), 'no longer authorized', false),
    ]) {
      var moved = 0;
      await show(tester, app(screen(submit: (_) async => throw error, onSubmitted: () => moved++)));
      await confirm(tester);
      expect(find.textContaining(text), findsOneWidget, reason: text);
      expect([moved, enabled(tester)], [0, again]);
      await tester.pumpWidget(const SizedBox());
    }
  });

  testWidgets('a photo opens and closes, and retake returns which view', (tester) async {
    Object? result;
    await show(
      tester,
      app(
        Builder(
          builder: (context) => TextButton(
            onPressed: () async =>
                result = await Navigator.of(context).push(MaterialPageRoute<Object>(builder: (_) => screen())),
            child: const Text('OPEN'),
          ),
        ),
      ),
    );
    await tap(tester, find.text('OPEN'));
    await tap(tester, find.byType(Image).first);
    expect(find.byType(InteractiveViewer), findsOneWidget);
    await tap(tester, find.byTooltip('Close'));
    expect(find.byType(InteractiveViewer), findsNothing);
    await tap(tester, find.text('Retake Left View'));
    expect(result, FaceAngle.left);
  });

  testWidgets('retaking the front view warns first', (tester) async {
    await show(tester, app(screen()));
    await tap(tester, find.text('Retake Front View'));
    expect(find.textContaining('also discards the left and right'), findsOneWidget);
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
