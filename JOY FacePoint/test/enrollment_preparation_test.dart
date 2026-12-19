import 'dart:async';

import 'package:camera/camera.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:joy_facepoint/core/services/camera_check.dart';
import 'package:joy_facepoint/core/services/enrollment_service.dart';
import 'package:joy_facepoint/core/services/roster_service.dart';
import 'package:joy_facepoint/ui/enrollment_preparation_screen.dart';
import 'package:joy_facepoint/ui/theme.dart';

const StaffMember _member = (id: 'e1', code: 'E1', name: 'Asha Raman', status: EnrollStatus.pending, enrolledAt: null);

Eligibility _answer({bool enrolled = false}) =>
    eligibilityFrom({'enrolled': enrolled, 'department': 'Assembly', 'checkedAt': '2026-12-14T09:30:00Z'});

Widget app(Widget child) => MaterialApp(
  theme: facePointTheme(),
  builder: (context, c) => MediaQuery(data: MediaQuery.of(context).copyWith(disableAnimations: true), child: c!),
  home: child,
);

EnrollmentPreparationScreen screen({
  Future<Eligibility> Function()? verify,
  Future<CameraStatus> Function()? camera,
  VoidCallback? onStart,
}) => EnrollmentPreparationScreen(
  member: _member,
  factory: 'Main Plant',
  verify: verify ?? () async => _answer(),
  checkCamera: camera ?? () async => CameraStatus.ready,
  preview: false,
  onStart: onStart ?? () {},
  onDone: () {},
);

Future<void> show(WidgetTester tester, Widget widget) async {
  tester.view.devicePixelRatio = 1;
  tester.view.physicalSize = const Size(600, 2600);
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

const _cta = 'Start Face Capture';

bool enabled(WidgetTester tester) =>
    tester.widget<FilledButton>(find.ancestor(of: find.text(_cta), matching: find.byType(FilledButton))).onPressed !=
    null;

Future<void> ready(WidgetTester tester) async {
  await tap(tester, find.text('Check Camera'));
  await tap(tester, find.byType(CheckboxListTile));
}

void main() {
  test('camera failures are told apart', () {
    for (final (code, status) in [
      ('CameraAccessDenied', CameraStatus.denied),
      ('CameraAccessDeniedWithoutPrompt', CameraStatus.denied),
      ('CameraAccessRestricted', CameraStatus.denied),
      ('cameraNotFound', CameraStatus.failed),
    ]) {
      expect(cameraFailure(CameraException(code, null)), status, reason: code);
    }
  });

  testWidgets('nothing is ready until it is checked and confirmed', (tester) async {
    var cameraChecks = 0;
    await show(
      tester,
      app(
        screen(
          camera: () async {
            cameraChecks++;
            return CameraStatus.ready;
          },
        ),
      ),
    );
    for (final text in [
      'Prepare for Face Enrollment',
      'Asha Raman',
      'Assembly',
      'New enrollment',
      'Before You Begin',
    ]) {
      expect(find.text(text), findsAtLeastNWidgets(1), reason: text);
    }
    expect(cameraChecks, 0); // permission is only asked after a tap
    expect(tester.widget<CheckboxListTile>(find.byType(CheckboxListTile)).value, false);
    expect(enabled(tester), false);
    await tap(tester, find.text('Check Camera'));
    expect(enabled(tester), false);
    await tap(tester, find.byType(CheckboxListTile));
    expect(enabled(tester), true);
    expect(find.textContaining('Face detected'), findsNothing);
  });

  testWidgets('each camera problem is explained, blocks and can be retried', (tester) async {
    for (final (status, text) in [
      (CameraStatus.denied, 'Camera access is required'),
      (CameraStatus.noCamera, 'A supported camera could not be found'),
      (CameraStatus.noFront, 'does not have an available front-facing camera'),
      (CameraStatus.failed, 'The camera could not be initialized'),
    ]) {
      await show(tester, app(screen(camera: () async => status)));
      await ready(tester);
      expect(find.textContaining(text), findsOneWidget, reason: text);
      expect(find.text('Check Again'), findsOneWidget);
      expect(enabled(tester), false);
      await tester.pumpWidget(const SizedBox());
    }
  });

  testWidgets('start asks the server and camera again, once', (tester) async {
    var asks = 0, cameras = 0, started = 0;
    final gate = Completer<Eligibility>();
    await show(
      tester,
      app(
        screen(
          verify: () => ++asks == 1 ? Future.value(_answer()) : gate.future,
          camera: () async {
            cameras++;
            return CameraStatus.ready;
          },
          onStart: () => started++,
        ),
      ),
    );
    await ready(tester);
    await tester.ensureVisible(find.text(_cta));
    await tester.tap(find.text(_cta));
    await tester.pump();
    await tester.tap(find.byType(FilledButton).last, warnIfMissed: false);
    expect(asks, 2);
    gate.complete(_answer());
    await tester.pumpAndSettle();
    expect([cameras, started], [2, 1]);
  });

  testWidgets('a camera lost or a status changed at start keeps you here', (tester) async {
    for (final changed in [false, true]) {
      var asks = 0, cameras = 0, started = 0;
      await show(
        tester,
        app(
          screen(
            verify: () async => _answer(enrolled: changed && ++asks > 1),
            camera: () async => ++cameras > 1 && !changed ? CameraStatus.denied : CameraStatus.ready,
            onStart: () => started++,
          ),
        ),
      );
      await ready(tester);
      await tap(tester, find.text(_cta));
      expect(started, 0);
      expect(find.textContaining(changed ? 'changed on the server' : 'Camera access is required'), findsOneWidget);
      await tester.pumpWidget(const SizedBox());
    }
  });

  testWidgets('a refusal from the server blocks and offers the way back', (tester) async {
    await show(tester, app(screen(verify: () async => throw const RosterException(401, 'Terminal token rejected'))));
    expect(find.textContaining('no longer authorized'), findsOneWidget);
    expect(find.text('Check Camera'), findsNothing);
    expect(find.text('Back to Employee Verification'), findsOneWidget);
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
