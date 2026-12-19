import 'dart:typed_data';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:joy_facepoint/core/services/camera_check.dart';
import 'package:joy_facepoint/core/services/liveness_check.dart';
import 'package:joy_facepoint/ui/camera_error_screen.dart';
import 'package:joy_facepoint/ui/liveness_screen.dart';
import 'package:joy_facepoint/ui/theme.dart';

Map<String, dynamic> shot({double score = 0.9, int faces = 1, String? model = 'm1'}) => {
  'faceCount': faces,
  'qualityOk': true,
  'livenessScore': score,
  'embedding': faces == 1 ? [1.0, 0.0] : <double>[],
  if (model != null) 'modelVersion': model,
};

class FakeCamera implements FaceCamera {
  FakeCamera(this.log, this.status);
  final List<String> log;
  final CameraStatus status;
  @override
  Future<CameraStatus> open() async {
    log.add('open');
    return status;
  }

  @override
  Widget preview() => const Text('LIVE');
  @override
  Future<Uint8List> capture() async => Uint8List(1);
  @override
  Future<void> close() async => log.add('close');
}

Future<void> show(
  WidgetTester tester, {
  required List<String> log,
  Map<String, dynamic> Function()? eval,
  CameraStatus status = CameraStatus.ready,
  List<LivenessEvidence>? accepted,
  VoidCallback? onCancel,
  VoidCallback? onFailed,
  void Function(CameraErrorKind)? onProblem,
}) => tester.pumpWidget(
  MaterialApp(
    theme: facePointTheme(),
    builder: (context, c) => MediaQuery(data: MediaQuery.of(context).copyWith(disableAnimations: true), child: c!),
    home: LivenessScreen(
      action: 'Check-In',
      location: 'Main Plant',
      preview: false,
      required: true,
      threshold: 0.8,
      camera: () => FakeCamera(log, status),
      evaluate: (_) async => (eval ?? shot)(),
      onAccepted: (e) {
        accepted?.add(e);
        log.add('accepted');
      },
      onProblem: onProblem ?? (kind) => log.add('problem:${kind.name}'),
      onFailed: onFailed ?? () => log.add('failed'),
      onCancel: onCancel ?? () {},
    ),
  ),
);

Future<void> run(WidgetTester tester, [int steps = 10]) async {
  for (var i = 0; i < steps; i++) {
    await tester.pump(const Duration(milliseconds: 500));
  }
}

void main() {
  LivenessCheck check({bool required = true}) => LivenessCheck(required: required, threshold: 0.8);

  test('two live shots in a row are needed', () {
    final c = check();
    expect(c.add(shot()), LivenessState.checking);
    expect(c.evidence, isNull);
    expect(c.add(shot(score: 0.2)), LivenessState.checking);
    expect(c.add(shot()), LivenessState.checking);
    expect(c.add(shot()), LivenessState.accepted);
    expect(c.evidence!.score, 0.9);
  });

  test('five low scores reject; shots without one clear face do not count', () {
    final c = check();
    for (var i = 0; i < 9; i++) {
      expect(c.add(shot(faces: i.isEven ? 0 : 2)), LivenessState.noFace);
    }
    for (var i = 0; i < 4; i++) {
      expect(c.add(shot(score: 0.1)), LivenessState.checking);
    }
    expect(c.add(shot(score: 0.1)), LivenessState.rejected);
    expect(c.evidence, isNull);
  });

  test('a missing model is unavailable, never a pass', () {
    expect(check().add(shot(model: null)), LivenessState.unavailable);
    expect(check(required: false).add(shot(model: null)), LivenessState.unavailable);
  });

  test('accepted evidence expires', () {
    final at = DateTime(2026, 1, 1, 9);
    final e = (embedding: [1.0], score: 0.9, modelVersion: 'm1', at: at);
    expect(isFresh(e, at.add(const Duration(seconds: 29))), true);
    expect(isFresh(e, at.add(const Duration(seconds: 31))), false);
  });

  testWidgets('passing releases the camera, then hands on once', (tester) async {
    final log = <String>[];
    final accepted = <LivenessEvidence>[];
    await show(tester, log: log, accepted: accepted);
    await tester.pump();
    expect(find.text('LIVE'), findsOneWidget);
    expect(find.textContaining('not verified by the server'), findsOneWidget);
    await run(tester);
    expect(log, ['open', 'close', 'accepted']);
    expect(accepted.single.embedding, [1.0, 0.0]);
  });

  testWidgets('a rejected check releases the camera and opens the failure screen once', (tester) async {
    final log = <String>[];
    await show(tester, log: log, eval: () => shot(score: 0.1));
    await run(tester);
    expect(log, ['open', 'close', 'failed']);
    expect(find.text('Try Again'), findsNothing);
    await tester.pumpWidget(const SizedBox());
  });

  testWidgets('unavailable model and camera problems never pass', (tester) async {
    final log = <String>[];
    await show(tester, log: log, eval: () => shot(model: null));
    await run(tester, 3);
    expect(find.text('Unable to start liveness verification.'), findsOneWidget);
    expect(log.contains('failed'), false);
    await tester.pumpWidget(const SizedBox());
    log.clear();
    await show(tester, log: log, status: CameraStatus.denied);
    await run(tester, 3);
    expect(log, contains('problem:permission'));
    expect(find.textContaining('Camera access is required'), findsOneWidget);
    expect(log.contains('accepted'), false);
    await tester.pumpWidget(const SizedBox());
  });

  testWidgets('backgrounding starts the check over, and nobody there returns to idle', (tester) async {
    final log = <String>[];
    var cancelled = 0;
    await show(tester, log: log, eval: () => shot(faces: 0), onCancel: () => cancelled++);
    await run(tester, 3);
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.paused);
    await run(tester, 3);
    expect(log.last, 'close');
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
    await run(tester, 3);
    expect(log.last, 'open');
    await tester.pump(const Duration(seconds: 46));
    expect(cancelled, 1);
    await tester.pumpWidget(const SizedBox());
  });

  testWidgets('fits phones, tablets and landscape', (tester) async {
    addTearDown(tester.view.reset);
    tester.view.devicePixelRatio = 1;
    for (final size in const [Size(320, 568), Size(800, 1280), Size(1280, 800)]) {
      tester.view.physicalSize = size;
      await show(tester, log: [], eval: () => shot(faces: 0));
      await run(tester, 2);
      expect(tester.takeException(), isNull, reason: '$size');
      await tester.pumpWidget(const SizedBox());
    }
  });
}
