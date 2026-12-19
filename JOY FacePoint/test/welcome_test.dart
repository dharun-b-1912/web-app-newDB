import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:joy_facepoint/ui/theme.dart';
import 'package:joy_facepoint/ui/welcome_screen.dart';

Widget app(Widget child) => MaterialApp(
      theme: facePointTheme(),
      builder: (context, c) => MediaQuery(data: MediaQuery.of(context).copyWith(disableAnimations: true), child: c!),
      home: child,
    );

WelcomeScreen welcome({
  DeviceStatus status = DeviceStatus.notRegistered,
  bool online = true,
  Future<void> Function()? onStart,
  Future<void> Function()? onVerify,
  VoidCallback? onSettings,
}) =>
    WelcomeScreen(
      status: status,
      online: online,
      version: '9.9.9',
      onStartSetup: onStart ?? () async {},
      onVerifyDevice: onVerify ?? () async {},
      onSettings: onSettings ?? () {},
    );

Future<void> tap(WidgetTester tester, Finder finder) async {
  await tester.ensureVisible(finder);
  await tester.tap(finder);
  await tester.pump();
}

void main() {
  testWidgets('shows the welcome artwork, status, actions and footer', (tester) async {
    await tester.pumpWidget(app(welcome()));
    final art = tester.widget<Image>(find.byType(Image));
    expect((art.image as AssetImage).assetName, 'assets/welcome.webp');
    expect(art.semanticLabel, 'JOY FacePoint. AI face attendance and access');
    for (final text in [
      'Device not registered',
      'Start Device Setup',
      'Already registered? Verify Device',
      'Powered by JOY PeopleHR',
      'JOY Corporate Solutions · Version 9.9.9',
    ]) {
      expect(find.text(text), findsOneWidget, reason: text);
    }
  });

  // 320x568 is left out: there the controls scroll, which the last test covers.
  testWidgets('controls fit on screen, below the logo, on phones and tablets', (tester) async {
    addTearDown(tester.view.reset);
    tester.view.devicePixelRatio = 1;
    for (final size in const [Size(360, 740), Size(393, 852), Size(768, 1024), Size(800, 907), Size(800, 1280)]) {
      tester.view.physicalSize = size;
      await tester.pumpWidget(app(welcome()));
      // The artwork is 940x1672; its logo starts near y=460 and its tagline ends near y=1075.
      final art = tester.getRect(find.byType(Image));
      final alignment = tester.widget<Image>(find.byType(Image)).alignment as Alignment;
      final scale = [art.width / 940, art.height / 1672].reduce((a, b) => a > b ? a : b);
      final cropped = (1672 * scale - art.height) * (alignment.y + 1) / 2;
      double onScreen(double y) => art.top + y * scale - cropped;
      expect(onScreen(460), greaterThanOrEqualTo(0), reason: '$size');
      expect(tester.getTopLeft(find.text('Device not registered')).dy, greaterThan(onScreen(1075)), reason: '$size');
      expect(tester.getBottomLeft(find.text('Powered by JOY PeopleHR')).dy, lessThan(size.height), reason: '$size');
      await tester.pumpWidget(const SizedBox());
    }
  });

  testWidgets('each device status is written out, not only coloured', (tester) async {
    const labels = {
      DeviceStatus.notRegistered: 'Device not registered',
      DeviceStatus.registrationRequired: 'Registration required',
      DeviceStatus.registered: 'Device registered',
      DeviceStatus.suspended: 'Device suspended',
      DeviceStatus.expired: 'Registration expired',
      DeviceStatus.unableToVerify: 'Unable to verify device',
    };
    for (final entry in labels.entries) {
      await tester.pumpWidget(app(welcome(status: entry.key)));
      expect(find.text(entry.value), findsOneWidget);
    }
  });

  testWidgets('while checking, neither setup action can be used', (tester) async {
    var calls = 0;
    await tester.pumpWidget(app(welcome(
      status: DeviceStatus.checking,
      onStart: () async => calls++,
      onVerify: () async => calls++,
    )));
    expect(find.text('Checking this device...'), findsOneWidget);
    await tester.ensureVisible(find.text('Start Device Setup'));
    await tester.tap(find.text('Start Device Setup'), warnIfMissed: false);
    await tester.tap(find.text('Already registered? Verify Device'), warnIfMissed: false);
    expect(calls, 0);
  });

  testWidgets('offline explains that setup needs a connection', (tester) async {
    await tester.pumpWidget(app(welcome(online: false)));
    expect(find.textContaining('Setup needs a network connection'), findsOneWidget);
  });

  testWidgets('a second tap is ignored until the first action returns', (tester) async {
    var starts = 0;
    final gate = Completer<void>();
    await tester.pumpWidget(app(welcome(onStart: () {
      starts++;
      return gate.future;
    })));
    await tap(tester, find.text('Start Device Setup'));
    await tap(tester, find.text('Start Device Setup'));
    expect(starts, 1);
    gate.complete();
    await tester.pump();
    await tap(tester, find.text('Start Device Setup'));
    expect(starts, 2);
  });

  testWidgets('verify and settings each run their own action', (tester) async {
    final log = <String>[];
    await tester.pumpWidget(app(welcome(onVerify: () async => log.add('verify'), onSettings: () => log.add('settings'))));
    await tap(tester, find.text('Already registered? Verify Device'));
    await tap(tester, find.byTooltip('Settings'));
    expect(log, ['verify', 'settings']);
  });

  testWidgets('fits 320, 360, 393, 430, tablet and landscape, also with large text', (tester) async {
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
          child: welcome(online: false),
        )));
        expect(tester.takeException(), isNull, reason: '$size x$scale');
        await tester.pumpWidget(const SizedBox());
      }
    }
  });
}
