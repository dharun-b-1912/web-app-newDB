import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:joy_facepoint/ui/device_mode_screen.dart';
import 'package:joy_facepoint/ui/device_setup_screens.dart';
import 'package:joy_facepoint/core/services/terminal_controller.dart';
import 'package:joy_facepoint/ui/theme.dart';
import 'package:shared_preferences/shared_preferences.dart';

Widget app(Widget child) => MaterialApp(
      theme: facePointTheme(),
      builder: (context, c) => MediaQuery(data: MediaQuery.of(context).copyWith(disableAnimations: true), child: c!),
      home: child,
    );

Future<void> show(WidgetTester tester, {Future<void> Function(DeviceMode)? onContinue}) async {
  await tester.pumpWidget(app(DeviceModeScreen(onContinue: onContinue ?? (_) async {})));
  await tester.pumpAndSettle();
}

Future<void> tap(WidgetTester tester, Finder finder) async {
  await tester.ensureVisible(finder);
  await tester.pump();
  await tester.tap(finder, warnIfMissed: false);
  await tester.pumpAndSettle();
}

int checks() => find.byIcon(Icons.check_circle).evaluate().length;

void main() {
  setUp(() => SharedPreferences.setMockInitialValues({}));

  testWidgets('renders header, progress and both cards', (tester) async {
    await show(tester);
    for (final text in [
      'Choose Device Mode',
      'How will this device be used at your organization?',
      'Step 1 of 4',
      'Factory Kiosk',
      'Assigned Device',
      'Recommended for factories',
    ]) {
      expect(find.text(text), findsOneWidget, reason: text);
    }
  });

  testWidgets('nothing is selected at first and Continue does nothing', (tester) async {
    final chosen = <DeviceMode>[];
    await show(tester, onContinue: (m) async => chosen.add(m));
    expect(checks(), 0);
    await tap(tester, find.text('Continue'));
    expect(chosen, isEmpty);
  });

  testWidgets('one mode at a time, a second tap keeps it, and it is passed on', (tester) async {
    final chosen = <DeviceMode>[];
    await show(tester, onContinue: (m) async => chosen.add(m));
    await tap(tester, find.text('Factory Kiosk'));
    await tap(tester, find.text('Factory Kiosk'));
    expect(checks(), 1);
    await tap(tester, find.text('Continue'));
    await tap(tester, find.text('Assigned Device'));
    expect(checks(), 1);
    expect(find.textContaining('not available yet'), findsOneWidget);
    await tap(tester, find.text('Continue'));
    expect(chosen.map((m) => m.value), ['factory_kiosk', 'assigned_device']);
  });

  testWidgets('the selection is restored, and a bad saved value is ignored', (tester) async {
    await show(tester);
    await tap(tester, find.text('Assigned Device'));
    await tester.pumpWidget(const SizedBox());
    await show(tester);
    expect(checks(), 1);
    expect(find.textContaining('not available yet'), findsOneWidget);

    SharedPreferences.setMockInitialValues({'facepoint_device_mode': 'spaceship'});
    await tester.pumpWidget(const SizedBox());
    await show(tester);
    expect(checks(), 0);
  });

  testWidgets('repeated taps open the next screen once', (tester) async {
    var calls = 0;
    final gate = Completer<void>();
    await show(tester, onContinue: (_) {
      calls++;
      return gate.future;
    });
    await tap(tester, find.text('Factory Kiosk'));
    await tap(tester, find.text('Continue'));
    await tap(tester, find.text('Continue'));
    expect(calls, 1);
    gate.complete();
  });

  testWidgets('learn more opens a sheet for that mode', (tester) async {
    await show(tester);
    await tap(tester, find.byKey(const Key('learn-assigned_device')));
    expect(find.text('About Assigned Device'), findsOneWidget);
    expect(checks(), 0);
  });

  testWidgets('registration shows what the chosen mode allows', (tester) async {
    final ctrl = TerminalController();
    Widget registration(DeviceMode? mode) => app(VerifyDeviceScreen(
        ctrl: ctrl, preview: false, title: 'Register Device', requiresMode: true, mode: mode));

    await tester.pumpWidget(registration(DeviceMode.factoryKiosk));
    expect(find.text('Mode: Factory Kiosk'), findsOneWidget);
    expect(find.text('Terminal key'), findsOneWidget);

    await tester.pumpWidget(registration(DeviceMode.assignedDevice));
    expect(find.textContaining('not available yet'), findsOneWidget);
    expect(find.text('Terminal key'), findsNothing);

    await tester.pumpWidget(registration(null));
    expect(find.textContaining('Choose a device mode first'), findsOneWidget);
    expect(find.text('Terminal key'), findsNothing);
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
          child: DeviceModeScreen(onContinue: (_) async {}),
        )));
        await tester.pumpAndSettle();
        expect(tester.takeException(), isNull, reason: '$size x$scale');
        await tester.pumpWidget(const SizedBox());
      }
    }
  });
}
