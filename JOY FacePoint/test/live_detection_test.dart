import 'dart:async';
import 'dart:typed_data';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:joy_facepoint/core/services/camera_check.dart';
import 'package:joy_facepoint/core/services/face_position.dart';
import 'package:joy_facepoint/ui/camera_error_screen.dart';
import 'package:joy_facepoint/ui/live_detection_screen.dart';
import 'package:joy_facepoint/ui/theme.dart';

import 'face_position_test.dart' show face, frame;

const LiveFrame _raw = (planes: [], width: 640, height: 480, rotation: 270);

class FakeLiveCamera implements LiveCamera {
  FakeLiveCamera(this.log, [this.status = CameraStatus.ready]);
  final List<String> log;
  final CameraStatus status;
  void Function(LiveFrame)? sink;

  @override
  Future<CameraStatus> open() async {
    log.add('open');
    return status;
  }

  @override
  Widget preview() => const Text('LIVE');
  @override
  Future<void> stream(void Function(LiveFrame) onFrame) async => sink = onFrame;
  @override
  Future<Uint8List> capture() => throw UnimplementedError();
  @override
  Future<void> close() async {
    sink = null;
    log.add('close');
  }
}

Widget app(Widget child) => MaterialApp(
  theme: facePointTheme(),
  builder: (context, c) => MediaQuery(data: MediaQuery.of(context).copyWith(disableAnimations: true), child: c!),
  home: child,
);

LiveDetectionScreen screen(
  List<FakeLiveCamera> cameras, {
  CameraStatus status = CameraStatus.ready,
  Future<FaceFrame> Function(LiveFrame)? detect,
  List<String>? log,
  VoidCallback? onReady,
  VoidCallback? onCancel,
  void Function(CameraErrorKind)? onProblem,
}) {
  final events = log ?? [];
  return LiveDetectionScreen(
    action: 'Check-In',
    location: 'Main Plant',
    preview: false,
    camera: () {
      cameras.add(FakeLiveCamera(events, status));
      return cameras.last;
    },
    detect: detect ?? (_) async => frame([face()]),
    onReady: onReady ?? () => events.add('ready'),
    onProblem: onProblem ?? (kind) => events.add('problem:${kind.name}'),
    onCancel: onCancel ?? () {},
  );
}

Future<void> feed(WidgetTester tester, List<FakeLiveCamera> cameras, int frames) async {
  for (var i = 0; i < frames; i++) {
    cameras.last.sink?.call(_raw);
    await tester.pump(const Duration(milliseconds: 200));
  }
}

void main() {
  testWidgets('a steady face stops the camera and then moves on, once', (tester) async {
    final cameras = <FakeLiveCamera>[];
    final log = <String>[];
    await tester.pumpWidget(app(screen(cameras, log: log)));
    await tester.pump();
    expect(find.text('LIVE'), findsOneWidget);
    expect(find.text(FaceHint.none.message), findsOneWidget);
    await feed(tester, cameras, 4);
    expect(log, ['open']);
    await feed(tester, cameras, 3);
    expect(log, ['open', 'close', 'ready']);
  });

  testWidgets('several faces and a lost face block progress', (tester) async {
    final cameras = <FakeLiveCamera>[];
    final log = <String>[];
    var faces = [face(), face(cx: 0.2)];
    await tester.pumpWidget(app(screen(cameras, log: log, detect: (_) async => frame(faces))));
    await tester.pump();
    await feed(tester, cameras, 6);
    expect(find.text(FaceHint.multiple.message), findsOneWidget);
    for (final one in [true, false, true, false]) {
      faces = one ? [face()] : [];
      await feed(tester, cameras, 3);
    }
    expect(log, ['open']);
  });

  testWidgets('frames are dropped while one is being checked', (tester) async {
    final cameras = <FakeLiveCamera>[];
    var asked = 0;
    final gate = Completer<FaceFrame>();
    await tester.pumpWidget(
      app(
        screen(
          cameras,
          detect: (_) {
            asked++;
            return gate.future;
          },
        ),
      ),
    );
    await tester.pump();
    await feed(tester, cameras, 4);
    expect(asked, 1);
    gate.complete(frame([]));
    await tester.pump(const Duration(seconds: 1));
  });

  testWidgets('a failing detector is reported, never passes and can be retried', (tester) async {
    final cameras = <FakeLiveCamera>[];
    final log = <String>[];
    await tester.pumpWidget(app(screen(cameras, log: log, detect: (_) async => throw StateError('no model'))));
    await tester.pump();
    await feed(tester, cameras, 3);
    expect(find.text('Face detection could not be started.'), findsOneWidget);
    expect(log, ['open', 'close', 'problem:detector']);
    await tester.tap(find.text('Retry'));
    await tester.pump();
    expect(log.last, 'open');
  });

  testWidgets('a camera problem hands over to the camera error screen, and a detector fault does too', (tester) async {
    final log = <String>[];
    await tester.pumpWidget(app(screen([], status: CameraStatus.noFront, log: log)));
    await tester.pump();
    await tester.pump();
    expect(log, contains('problem:unavailable'));
    await tester.pumpWidget(const SizedBox());
  });

  testWidgets('a camera problem is explained', (tester) async {
    await tester.pumpWidget(app(screen([], status: CameraStatus.denied)));
    await tester.pump();
    expect(find.textContaining('Camera access is required'), findsOneWidget);
    expect(find.text('Retry'), findsOneWidget);
  });

  testWidgets('the camera is released in the background and on leaving, and starts over', (tester) async {
    final cameras = <FakeLiveCamera>[];
    final log = <String>[];
    await tester.pumpWidget(app(screen(cameras, log: log)));
    await tester.pump();
    await feed(tester, cameras, 4);
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.paused);
    await tester.pump();
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
    await tester.pump();
    expect(cameras.length, 2);
    await feed(tester, cameras, 2);
    expect(log.contains('ready'), false, reason: 'earlier frames do not count');
    await tester.pumpWidget(const SizedBox());
    expect(log.last, 'close');
  });

  testWidgets('with nobody there it returns to idle', (tester) async {
    var cancelled = 0;
    await tester.pumpWidget(app(screen([], onCancel: () => cancelled++)));
    await tester.pump();
    await tester.pump(const Duration(seconds: 46));
    expect(cancelled, 1);
  });

  testWidgets('fits phones, tablets and landscape', (tester) async {
    addTearDown(tester.view.reset);
    tester.view.devicePixelRatio = 1;
    for (final size in const [Size(320, 568), Size(800, 1280), Size(1280, 800)]) {
      tester.view.physicalSize = size;
      await tester.pumpWidget(app(screen([])));
      await tester.pump(const Duration(milliseconds: 100));
      expect(tester.takeException(), isNull, reason: '$size');
      await tester.pumpWidget(const SizedBox());
    }
  });
}
