import 'dart:convert';
import 'dart:typed_data';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:joy_facepoint/core/services/camera_check.dart';
import 'package:joy_facepoint/core/services/enrollment_service.dart';
import 'package:joy_facepoint/core/services/roster_service.dart';
import 'package:joy_facepoint/ui/face_capture_screen.dart';
import 'package:joy_facepoint/ui/theme.dart';

const StaffMember _member = (id: 'e1', code: 'E1', name: 'Asha Raman', status: EnrollStatus.pending, enrolledAt: null);
final FaceCapture _front = (embedding: [1.0, 0.0], modelVersion: 'm1', photo: Uint8List(0), takenAt: DateTime(2026));

class FakeCamera implements FaceCamera {
  FakeCamera(this.log);
  final List<String> log;
  @override
  Future<CameraStatus> open() async {
    log.add('open');
    return CameraStatus.ready;
  }

  @override
  Widget preview() => const Text('LIVE');
  @override
  Future<Uint8List> capture() async =>
      base64Decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==');
  @override
  Future<void> close() async => log.add('close');
}

Widget app(Widget child) => MaterialApp(
  theme: facePointTheme(),
  builder: (context, c) => MediaQuery(data: MediaQuery.of(context).copyWith(disableAnimations: true), child: c!),
  home: child,
);

/// Each capture takes the next template.
FaceCaptureScreen screen({
  List<String>? log,
  List<List<double>>? faces,
  Future<Eligibility> Function()? verify,
  void Function(List<FaceCapture>)? onDone,
}) {
  final queue =
      faces ??
      [
        [0.9, 0.1],
        [0.8, 0.2],
        [0.7, 0.3],
      ];
  var next = 0;
  return FaceCaptureScreen(
    member: _member,
    front: _front,
    camera: () => FakeCamera(log ?? []),
    evaluate: (_) async => {
      'faceCount': 1,
      'qualityOk': true,
      'livenessScore': 0.95,
      'embedding': queue[next++],
      'modelVersion': 'm1',
    },
    verify: verify ?? () async => eligibilityFrom({'checkedAt': '2026-12-14T09:30:00Z'}),
    preview: false,
    onDone: onDone ?? (_) => null,
  );
}

Future<void> tap(WidgetTester tester, Finder finder) async {
  await tester.ensureVisible(finder);
  await tester.pump();
  await tester.tap(finder, warnIfMissed: false);
  await tester.pumpAndSettle();
}

Future<void> take(WidgetTester tester, String side) async {
  await tap(tester, find.byTooltip('Capture $side View'));
  await tap(tester, find.text('Use This Photo'));
}

void main() {
  testWidgets('starts at the left view with the front already done and no second consent', (tester) async {
    final log = <String>[];
    await tester.pumpWidget(app(screen(log: log)));
    await tester.pumpAndSettle();
    expect(log, ['open']);
    expect(find.byType(CheckboxListTile), findsNothing);
    expect(find.text('Turn Your Face Slightly Left'), findsOneWidget);
    expect(find.text('Capture Progress'), findsOneWidget);
    expect(find.text('Front View'), findsOneWidget);
    expect(find.textContaining('angle reached'), findsNothing);
  });

  testWidgets('left then right, then all three go to review in order', (tester) async {
    List<FaceCapture>? done;
    await tester.pumpWidget(app(screen(onDone: (t) => done = t)));
    await tester.pumpAndSettle();
    await take(tester, 'Left');
    expect(find.text('Review All Captures'), findsNothing);
    await tap(tester, find.text('Continue to Next Angle'));
    expect(find.text('Turn Your Face Slightly Right'), findsOneWidget);
    await take(tester, 'Right');
    await tap(tester, find.text('Review All Captures'));
    expect(done!.map((t) => t.embedding.first), [1.0, 0.9, 0.8]);
  });

  testWidgets('another face is refused', (tester) async {
    await tester.pumpWidget(
      app(
        screen(
          faces: [
            [0.0, 1.0],
          ],
        ),
      ),
    );
    await tester.pumpAndSettle();
    await tap(tester, find.byTooltip('Capture Left View'));
    expect(find.text('Not the same person'), findsOneWidget);
    expect(find.text('Use This Photo'), findsNothing);
  });

  testWidgets('retaking one angle leaves the others', (tester) async {
    List<FaceCapture>? done;
    await tester.pumpWidget(app(screen(onDone: (t) => done = t)));
    await tester.pumpAndSettle();
    await take(tester, 'Left');
    await tap(tester, find.text('Continue to Next Angle'));
    await take(tester, 'Right');
    await tap(tester, find.text('Retake Left View'));
    await take(tester, 'Left');
    await tap(tester, find.text('Review All Captures'));
    expect(done!.map((t) => t.embedding.first), [1.0, 0.7, 0.8]);
  });

  testWidgets('a server refusal keeps the angle pending', (tester) async {
    await tester.pumpWidget(app(screen(verify: () async => throw const RosterException(401, 'no'))));
    await tester.pumpAndSettle();
    await take(tester, 'Left');
    expect(find.textContaining('no longer authorized'), findsOneWidget);
    expect(find.text('Continue to Next Angle'), findsNothing);
  });

  testWidgets('leaving with captured angles asks first', (tester) async {
    await tester.pumpWidget(
      app(
        Builder(
          builder: (context) => TextButton(
            onPressed: () => Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => screen())),
            child: const Text('OPEN'),
          ),
        ),
      ),
    );
    await tap(tester, find.text('OPEN'));
    await take(tester, 'Left');
    await tap(tester, find.byType(BackButton));
    expect(find.text('Discard the captured angles?'), findsOneWidget);
    await tap(tester, find.text('Keep capturing'));
    expect(find.text('Continue to Next Angle'), findsOneWidget);
    await tap(tester, find.byType(BackButton));
    await tap(tester, find.text('Discard'));
    expect(find.text('OPEN'), findsOneWidget);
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
        expect(tester.takeException(), isNull, reason: 'live $size x$scale');
        await take(tester, 'Left');
        expect(tester.takeException(), isNull, reason: 'panel $size x$scale');
        await tester.pumpWidget(const SizedBox());
      }
    }
  });
}
