import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:joy_facepoint/core/services/camera_check.dart';
import 'package:joy_facepoint/ui/camera_error_screen.dart';
import 'package:joy_facepoint/ui/theme.dart';

Future<void> show(WidgetTester tester, CameraErrorKind kind, List<String> log) => tester.pumpWidget(
  MaterialApp(
    theme: facePointTheme(),
    builder: (context, c) => MediaQuery(data: MediaQuery.of(context).copyWith(disableAnimations: true), child: c!),
    home: CameraErrorScreen(
      action: 'Check-In',
      location: 'Main Plant',
      preview: false,
      kind: kind,
      onRetry: () => log.add('retry'),
      onSettings: () => log.add('settings'),
      onCancel: () => log.add('cancel'),
    ),
  ),
);

void main() {
  test('only the problems the camera really reports are named', () {
    expect(cameraErrorKind(CameraStatus.denied), CameraErrorKind.permission);
    expect(cameraErrorKind(CameraStatus.noCamera), CameraErrorKind.unavailable);
    expect(cameraErrorKind(CameraStatus.noFront), CameraErrorKind.unavailable);
    expect(cameraErrorKind(CameraStatus.failed), CameraErrorKind.startFailed);
  });

  testWidgets('each problem has its own heading and message, and says nothing was recorded', (tester) async {
    for (final (kind, heading, message) in [
      (CameraErrorKind.permission, 'Camera Permission Required', 'Please allow camera access to continue.'),
      (CameraErrorKind.unavailable, 'Camera Unavailable', "We couldn't find a working front camera on this device."),
      (CameraErrorKind.startFailed, 'Unable to Start Camera', "We couldn't start the camera. Please try again."),
      (CameraErrorKind.detector, 'Face Detection Unavailable', "Face detection couldn't be started. Please try again."),
    ]) {
      await show(tester, kind, []);
      expect(find.text(heading), findsOneWidget, reason: '$kind');
      expect(find.text(message), findsOneWidget, reason: '$kind');
      expect(find.text('No attendance was recorded.'), findsOneWidget);
      expect(find.text('Try Again'), findsOneWidget);
      await tester.pumpWidget(const SizedBox());
    }
  });

  testWidgets('claims no lighting, blur, face or identity cause, and shows no technical detail', (tester) async {
    for (final kind in CameraErrorKind.values) {
      await show(tester, kind, []);
      for (final word in ['lighting', 'blur', 'dark', 'liveness', 'mismatch', 'exception', 'CameraAccess', 'upload']) {
        expect(find.textContaining(RegExp(word, caseSensitive: false)), findsNothing, reason: '$kind $word');
      }
      await tester.pumpWidget(const SizedBox());
    }
  });

  testWidgets('only a permission problem offers Camera Settings', (tester) async {
    for (final kind in CameraErrorKind.values) {
      await show(tester, kind, []);
      expect(find.text('Camera Settings'), kind == CameraErrorKind.permission ? findsOneWidget : findsNothing,
          reason: '$kind');
      await tester.pumpWidget(const SizedBox());
    }
  });

  testWidgets('after Camera Settings, coming back checks the camera again once, never assuming it was granted', (tester) async {
    final log = <String>[];
    await show(tester, CameraErrorKind.permission, log);
    await tester.ensureVisible(find.text('Camera Settings'));
    await tester.tap(find.text('Camera Settings'));
    await tester.pump();
    expect(log, ['settings']);
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.paused);
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
    await tester.pump();
    expect(log, ['settings', 'retry']);
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.paused);
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
    await tester.pump();
    expect(log, ['settings', 'retry']);
  });

  testWidgets('resuming without having opened settings does not retry', (tester) async {
    final log = <String>[];
    await show(tester, CameraErrorKind.permission, log);
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.paused);
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
    await tester.pump();
    expect(log, isEmpty);
  });

  testWidgets('Try Again retries once, assistance is only words, Back to Start cancels', (tester) async {
    final log = <String>[];
    await show(tester, CameraErrorKind.startFailed, log);
    await tester.ensureVisible(find.text('Try Again'));
    await tester.tap(find.text('Try Again'));
    await tester.tap(find.text('Try Again'), warnIfMissed: false);
    await tester.pump();
    expect(log, ['retry']);
    await tester.pumpWidget(const SizedBox());
    log.clear();
    await show(tester, CameraErrorKind.startFailed, log);
    await tester.ensureVisible(find.text('Get Assistance'));
    await tester.tap(find.text('Get Assistance'));
    await tester.pump();
    expect(find.text('Please contact your factory supervisor for assistance.'), findsOneWidget);
    await tester.ensureVisible(find.text('Back to Start'));
    await tester.tap(find.text('Back to Start'));
    expect(log, ['cancel']);
  });

  testWidgets('an abandoned screen returns to idle', (tester) async {
    final log = <String>[];
    await show(tester, CameraErrorKind.unavailable, log);
    await tester.pump(const Duration(seconds: 46));
    expect(log, ['cancel']);
  });

  testWidgets('fits phones, tablets and landscape', (tester) async {
    addTearDown(tester.view.reset);
    tester.view.devicePixelRatio = 1;
    for (final size in const [Size(320, 568), Size(800, 1280), Size(1280, 800)]) {
      tester.view.physicalSize = size;
      for (final kind in CameraErrorKind.values) {
        await show(tester, kind, []);
        await tester.pump(const Duration(milliseconds: 300));
        expect(tester.takeException(), isNull, reason: '$size $kind');
        await tester.pumpWidget(const SizedBox());
      }
    }
  });
}
