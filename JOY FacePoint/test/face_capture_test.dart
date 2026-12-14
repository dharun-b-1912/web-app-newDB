import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:camera/camera.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:joy_facepoint/core/services/camera_check.dart';
import 'package:joy_facepoint/core/services/enrollment_service.dart';
import 'package:joy_facepoint/core/services/roster_service.dart';
import 'package:joy_facepoint/ui/face_capture_screen.dart';
import 'package:joy_facepoint/ui/theme.dart';

const StaffMember _member = (id: 'e1', code: 'E1', name: 'Asha Raman', status: EnrollStatus.pending, enrolledAt: null);

final _png = base64Decode(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
);

class FakeCamera implements FaceCamera {
  FakeCamera([this.status = CameraStatus.ready, this.gate]);
  final CameraStatus status;
  final Completer<Uint8List>? gate;
  int captures = 0;
  bool closed = false;

  @override
  Future<CameraStatus> open() async => status;
  @override
  Widget preview() => const Text('LIVE');
  @override
  Future<Uint8List> capture() {
    captures++;
    return gate?.future ?? Future.value(_png);
  }

  @override
  Future<void> close() async => closed = true;
}

const _good = {
  'faceCount': 1,
  'qualityOk': true,
  'brightness': 120.0,
  'livenessScore': 0.95,
  'embedding': [0.5, 0.5],
  'modelVersion': 'm1',
};

Widget app(Widget child) => MaterialApp(
  theme: facePointTheme(),
  builder: (context, c) => MediaQuery(data: MediaQuery.of(context).copyWith(disableAnimations: true), child: c!),
  home: child,
);

FaceCaptureScreen screen({
  required FakeCamera Function() camera,
  Map<String, dynamic> Function()? eval,
  Future<Eligibility> Function()? verify,
  void Function(FaceTemplate)? onAccepted,
}) => FaceCaptureScreen(
  member: _member,
  camera: camera,
  evaluate: (_) async => eval?.call() ?? _good,
  verify: verify ?? () async => eligibilityFrom({'checkedAt': '2026-12-14T09:30:00Z'}),
  preview: false,
  onDone: (all) => onAccepted?.call(all.single),
);

Future<void> tap(WidgetTester tester, Finder finder) async {
  await tester.ensureVisible(finder);
  await tester.pump();
  await tester.tap(finder, warnIfMissed: false);
  await tester.pumpAndSettle();
}

Future<void> startCamera(WidgetTester tester) async {
  await tap(tester, find.byType(CheckboxListTile));
  await tap(tester, find.text('Start Camera'));
}

const _next = 'Continue to Multi-Angle Capture';

void main() {
  test('a photo file is removed once read', () async {
    final file = File('${Directory.systemTemp.createTempSync().path}/p.jpg')..writeAsBytesSync([1, 2, 3]);
    expect(await readAndDelete(XFile(file.path)), [1, 2, 3]);
    expect(file.existsSync(), false);
  });

  testWidgets('the camera stays off until the employee agrees', (tester) async {
    var opened = 0;
    await tester.pumpWidget(
      app(
        screen(
          camera: () {
            opened++;
            return FakeCamera();
          },
        ),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.textContaining('I agree that my employer'), findsOneWidget);
    expect(find.text('LIVE'), findsNothing);
    expect(tester.widget<CheckboxListTile>(find.byType(CheckboxListTile)).value, false);
    await tap(tester, find.text('Start Camera'));
    expect(opened, 0);
    await startCamera(tester);
    expect(opened, 1);
    expect(find.text('LIVE'), findsOneWidget);
    expect(find.text('Position your face inside the frame.'), findsOneWidget);
    expect(find.textContaining('Face detected'), findsNothing);
  });

  testWidgets('a camera problem is shown and can be retried', (tester) async {
    var tries = 0;
    await tester.pumpWidget(
      app(screen(camera: () => FakeCamera(++tries == 1 ? CameraStatus.denied : CameraStatus.ready))),
    );
    await startCamera(tester);
    expect(find.textContaining('Camera access is required'), findsOneWidget);
    expect(find.byTooltip('Capture Photo'), findsNothing);
    await tap(tester, find.text('Retry'));
    expect(find.text('LIVE'), findsOneWidget);
  });

  testWidgets('one capture at a time, then review with real results', (tester) async {
    final gate = Completer<Uint8List>();
    final camera = FakeCamera(CameraStatus.ready, gate);
    await tester.pumpWidget(app(screen(camera: () => camera)));
    await startCamera(tester);
    await tester.tap(find.byTooltip('Capture Photo'));
    await tester.pump();
    await tester.tap(find.byTooltip('Capture Photo'), warnIfMissed: false);
    await tester.pump();
    expect(camera.captures, 1);
    gate.complete(_png);
    await tester.pumpAndSettle();
    expect(find.text('Review Your Photo'), findsOneWidget);
    expect(find.byType(Image), findsOneWidget);
    expect(camera.closed, true);
    expect(find.text('One face found'), findsOneWidget);
  });

  testWidgets('a refused photo cannot continue and can be retaken', (tester) async {
    for (final (eval, shown) in [
      ({'faceCount': 0, 'qualityOk': true, 'error': 'No face detected in frame'}, 'No face detected in frame'),
      ({'faceCount': 2, 'qualityOk': true, 'error': 'Multiple faces detected (2)'}, 'Multiple faces detected (2)'),
      ({..._good, 'livenessScore': 0.2}, 'Liveness check failed'),
    ]) {
      var opened = 0;
      await tester.pumpWidget(
        app(
          screen(
            camera: () {
              opened++;
              return FakeCamera();
            },
            eval: () => eval,
          ),
        ),
      );
      await startCamera(tester);
      await tap(tester, find.byTooltip('Capture Photo'));
      expect(find.text(shown), findsOneWidget);
      expect(find.text(_next), findsNothing);
      await tap(tester, find.text('Retake Photo'));
      expect((find.text('LIVE').evaluate().length, opened), (1, 2));
      await tester.pumpWidget(const SizedBox());
    }
  });

  testWidgets('an accepted photo continues only after the server answers', (tester) async {
    FaceTemplate? accepted;
    var asks = 0;
    await tester.pumpWidget(
      app(
        screen(
          camera: FakeCamera.new,
          verify: () async => ++asks == 1
              ? throw const RosterException(0, 'offline')
              : eligibilityFrom({'checkedAt': '2026-12-14T09:30:00Z'}),
          onAccepted: (c) => accepted = c,
        ),
      ),
    );
    await startCamera(tester);
    await tap(tester, find.byTooltip('Capture Photo'));
    await tap(tester, find.text(_next));
    expect(accepted, null);
    expect(find.textContaining('has not been submitted'), findsOneWidget);
    await tap(tester, find.text(_next));
    expect(accepted!.embedding, [0.5, 0.5]);
    expect(accepted!.modelVersion, 'm1');
  });

  testWidgets('the camera is released in the background and on leaving', (tester) async {
    final cameras = <FakeCamera>[];
    await tester.pumpWidget(
      app(
        screen(
          camera: () {
            cameras.add(FakeCamera());
            return cameras.last;
          },
        ),
      ),
    );
    await startCamera(tester);
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.paused);
    await tester.pump();
    expect(cameras.single.closed, true);
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
    await tester.pumpAndSettle();
    expect(cameras.length, 2);
    await tester.pumpWidget(const SizedBox());
    expect(cameras.last.closed, true);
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
              child: screen(camera: FakeCamera.new),
            ),
          ),
        );
        await startCamera(tester);
        expect(tester.takeException(), isNull, reason: 'live $size x$scale');
        await tap(tester, find.byTooltip('Capture Photo'));
        expect(tester.takeException(), isNull, reason: 'review $size x$scale');
        await tester.pumpWidget(const SizedBox());
      }
    }
  });
}
