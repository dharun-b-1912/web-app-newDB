import 'dart:async';
import 'dart:typed_data';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:joy_facepoint/core/models/terminal_models.dart';
import 'package:joy_facepoint/core/services/qr_camera.dart';
import 'package:joy_facepoint/core/services/qr_validation.dart';
import 'package:joy_facepoint/ui/qr_scanner_screen.dart';
import 'package:joy_facepoint/ui/theme.dart';
import 'package:zxing2/qrcode.dart';

class FakeCamera implements QrCamera {
  final Object? openError;
  final bool hasTorch;
  FakeCamera({this.openError, this.hasTorch = true});

  int opened = 0, closed = 0;
  bool torch = false;
  void Function(String)? _onCode;
  void scan(String code) => _onCode!(code);

  @override
  Future<void> open(void Function(String code) onCode) async {
    opened++;
    if (openError != null) throw openError!;
    _onCode = onCode;
  }

  @override
  Future<void> setTorch(bool on) async {
    if (!hasTorch) throw StateError('no flash');
    torch = on;
  }

  @override
  Widget preview() => const ColoredBox(key: Key('live'), color: Colors.black);

  @override
  Future<void> close() async => closed++;
}

Widget app(Widget child) => MaterialApp(
      theme: facePointTheme(),
      builder: (context, c) => MediaQuery(data: MediaQuery.of(context).copyWith(disableAnimations: true), child: c!),
      home: child,
    );

Future<FakeCamera> show(
  WidgetTester tester, {
  FakeCamera? camera,
  QrValidator? validate,
  DeviceMode? mode = DeviceMode.factoryKiosk,
  bool preview = false,
}) async {
  final fake = camera ?? FakeCamera();
  await tester.pumpWidget(app(QrScannerScreen(
    mode: mode,
    camera: () => fake,
    validate: validate ?? pendingValidator,
    preview: preview,
  )));
  await tester.pumpAndSettle();
  return fake;
}

Future<void> tap(WidgetTester tester, Finder finder) async {
  await tester.ensureVisible(finder);
  await tester.pump();
  await tester.tap(finder, warnIfMissed: false);
  await tester.pumpAndSettle();
}

QrValidator saying(QrVerdict verdict) => (_, mode) async => QrResult(verdict, organization: 'Sample Factory');

void main() {
  test('the decoder reads a real QR image, with a padded row stride', () {
    final matrix = Encoder.encode('JOY-TEST-123', ErrorCorrectionLevel.m).matrix!;
    const scale = 8, quiet = 4;
    final side = (matrix.width + quiet * 2) * scale, stride = side + 16;
    final bytes = Uint8List(stride * side)..fillRange(0, stride * side, 255);
    for (var y = 0; y < matrix.height; y++) {
      for (var x = 0; x < matrix.width; x++) {
        if (matrix.get(x, y) != 1) continue;
        for (var dy = 0; dy < scale; dy++) {
          final row = ((y + quiet) * scale + dy) * stride + (x + quiet) * scale;
          bytes.fillRange(row, row + scale, 0);
        }
      }
    }
    expect(decodeQr((bytes: bytes, width: side, height: side, rowStride: stride)), 'JOY-TEST-123');
    expect(decodeQr((bytes: Uint8List(64 * 64), width: 64, height: 64, rowStride: 64)), isNull);
  });

  testWidgets('shows the camera, the mode and the guidance', (tester) async {
    final camera = await show(tester, mode: DeviceMode.assignedDevice);
    for (final text in [
      'Scan Registration QR',
      'Assigned Device',
      'Camera Ready',
      'Align QR Code Within Frame',
      'Step 2 of 4',
    ]) {
      expect(find.text(text), findsOneWidget, reason: text);
    }
    expect(find.byKey(const Key('live')), findsOneWidget);
    expect(camera.opened, 1);
  });

  testWidgets('with no server check a scan registers nothing and hides the code', (tester) async {
    final camera = await show(tester);
    camera.scan('secret-token');
    await tester.pumpAndSettle();
    expect(find.text('QR Registration Not Set Up'), findsOneWidget);
    expect(find.text('Registration Code Verified'), findsNothing);
    expect(find.textContaining('secret-token'), findsNothing);
    expect(camera.closed, 1);
  });

  testWidgets('one code is validated once, and success waits for the server', (tester) async {
    final gate = Completer<QrResult>();
    var calls = 0;
    final camera = await show(tester, validate: (code, mode) {
      calls++;
      return gate.future;
    });
    camera.scan('a');
    camera.scan('a');
    await tester.pump(const Duration(milliseconds: 1));
    await tester.pump();
    expect(find.text('Validating Registration...'), findsOneWidget);
    expect(find.text('Registration Code Verified'), findsNothing);
    expect(calls, 1);
    gate.complete(const QrResult(QrVerdict.valid, organization: 'Sample Factory'));
    await tester.pumpAndSettle();
    expect(find.text('Registration Code Verified'), findsOneWidget);
    expect(find.text('Sample Factory'), findsOneWidget);
    expect(find.text('Continue Registration'), findsOneWidget);
  });

  testWidgets('each refusal is named and a new scan can be started', (tester) async {
    for (final (verdict, title) in [
      (QrVerdict.invalid, 'Invalid Registration QR'),
      (QrVerdict.expired, 'Registration QR Expired'),
      (QrVerdict.used, 'Registration Code Already Used'),
      (QrVerdict.offline, 'Unable to Verify QR'),
    ]) {
      final camera = await show(tester, validate: saying(verdict));
      camera.scan('x');
      await tester.pumpAndSettle();
      expect(find.text(title), findsOneWidget);
      await tap(tester, find.text('Try Again'));
      expect(find.text('Camera Ready'), findsOneWidget);
      expect(camera.opened, 2);
      await tester.pumpWidget(const SizedBox());
    }
  });

  testWidgets('a failing check or an oversized code is refused', (tester) async {
    var camera = await show(tester, validate: (_, mode) async => throw StateError('boom'));
    camera.scan('x');
    await tester.pumpAndSettle();
    expect(find.text('Unable to Verify QR'), findsOneWidget);
    await tester.pumpWidget(const SizedBox());

    var calls = 0;
    camera = await show(tester, validate: (_, mode) async {
      calls++;
      return const QrResult(QrVerdict.valid);
    });
    camera.scan('x' * 3000);
    await tester.pumpAndSettle();
    expect(find.text('Invalid Registration QR'), findsOneWidget);
    expect(calls, 0);
  });

  testWidgets('denied permission explains itself and can be retried', (tester) async {
    final camera = await show(tester, camera: FakeCamera(openError: const CameraDenied()));
    expect(find.text('Camera Permission Needed'), findsOneWidget);
    expect(find.textContaining('Settings'), findsOneWidget);
    await tap(tester, find.text('Retry'));
    expect(camera.opened, 2);
  });

  testWidgets('an unavailable camera offers manual entry', (tester) async {
    await show(tester, camera: FakeCamera(openError: const CameraMissing()));
    expect(find.text('Camera Unavailable'), findsOneWidget);
    expect(find.text('Enter Registration Code Manually'), findsOneWidget);
  });

  testWidgets('the flashlight toggles, or says it is missing', (tester) async {
    final camera = await show(tester);
    await tap(tester, find.text('Flashlight off'));
    expect(camera.torch, isTrue);
    expect(find.text('Flashlight on'), findsOneWidget);
    await tester.pumpWidget(const SizedBox());

    await show(tester, camera: FakeCamera(hasTorch: false));
    await tap(tester, find.text('Flashlight off'));
    expect(find.text('Flashlight not available'), findsOneWidget);
  });

  testWidgets('the camera is released in the background, resumed once, and released on leaving', (tester) async {
    final camera = await show(tester);
    for (final state in [AppLifecycleState.inactive, AppLifecycleState.paused]) {
      tester.binding.handleAppLifecycleStateChanged(state);
    }
    await tester.pumpAndSettle();
    expect(camera.closed, 1);
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
    await tester.pumpAndSettle();
    expect(camera.opened, 2);
    await tester.pumpWidget(const SizedBox());
    expect(camera.closed, 2);
  });

  testWidgets('manual entry and back return to registration', (tester) async {
    for (final finder in [find.text('Enter Registration Code Manually'), find.byTooltip('Back')]) {
      final camera = FakeCamera();
      await tester.pumpWidget(app(Builder(
        builder: (context) => TextButton(
          onPressed: () => Navigator.of(context).push(MaterialPageRoute<void>(
            builder: (_) => QrScannerScreen(
                mode: DeviceMode.factoryKiosk, camera: () => camera, validate: pendingValidator, preview: false),
          )),
          child: const Text('registration'),
        ),
      )));
      await tap(tester, find.text('registration'));
      await tap(tester, finder);
      expect(find.text('registration'), findsOneWidget);
      expect(camera.closed, 1);
      await tester.pumpWidget(const SizedBox());
    }
  });

  testWidgets('preview never opens the camera and labels its samples', (tester) async {
    final camera = await show(tester, preview: true);
    expect(camera.opened, 0);
    expect(find.textContaining('Preview'), findsAtLeastNWidgets(1));
    await tap(tester, find.text('Sample: expired'));
    expect(find.text('Registration QR Expired'), findsOneWidget);
    await tap(tester, find.text('Try Again'));
    expect(camera.opened, 0);
  });

  testWidgets('without a mode the camera stays off', (tester) async {
    final camera = await show(tester, mode: null);
    expect(find.textContaining('Choose a device mode first'), findsOneWidget);
    expect(camera.opened, 0);
  });

  testWidgets('fits small phones, tablet and landscape, also with large text', (tester) async {
    addTearDown(tester.view.reset);
    tester.view.devicePixelRatio = 1;
    for (final size in const [
      Size(320, 568),
      Size(360, 740),
      Size(393, 852),
      Size(430, 932),
      Size(800, 1280),
      Size(1280, 800),
    ]) {
      for (final scale in [1.0, 1.5]) {
        tester.view.physicalSize = size;
        await tester.pumpWidget(app(MediaQuery(
          data: MediaQueryData(size: size, textScaler: TextScaler.linear(scale), disableAnimations: true),
          child: QrScannerScreen(
              mode: DeviceMode.factoryKiosk, camera: () => FakeCamera(), validate: pendingValidator, preview: false),
        )));
        await tester.pumpAndSettle();
        expect(tester.takeException(), isNull, reason: '$size x$scale');
        await tester.pumpWidget(const SizedBox());
      }
    }
  });
}
