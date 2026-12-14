import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:joy_facepoint/ui/device_mode_screen.dart';
import 'package:joy_facepoint/ui/theme.dart';

Widget app(Widget child) => MaterialApp(
      theme: facePointTheme(),
      builder: (context, c) => MediaQuery(data: MediaQuery.of(context).copyWith(disableAnimations: true), child: c!),
      home: child,
    );

Future<void> tap(WidgetTester tester, Finder finder) async {
  await tester.ensureVisible(finder);
  await tester.tap(finder, warnIfMissed: false);
  await tester.pump();
}

void main() {
  testWidgets('factory kiosk is preselected and continues', (tester) async {
    var calls = 0;
    await tester.pumpWidget(app(DeviceModeScreen(onContinue: () async => calls++)));
    expect(find.text('Choose Setup Mode'), findsOneWidget);
    expect(find.text('How will this device be used?'), findsOneWidget);
    expect(find.text('Factory Kiosk\n(Shared Device)'), findsOneWidget);
    expect(find.text('Assigned Device\n(Per Employee)'), findsOneWidget);
    await tap(tester, find.text('Continue'));
    expect(calls, 1);
  });

  testWidgets('assigned device says it is not available and cannot continue', (tester) async {
    var calls = 0;
    await tester.pumpWidget(app(DeviceModeScreen(onContinue: () async => calls++)));
    await tap(tester, find.text('Assigned Device\n(Per Employee)'));
    expect(find.textContaining('not available yet'), findsOneWidget);
    await tap(tester, find.text('Continue'));
    expect(calls, 0);

    await tap(tester, find.text('Factory Kiosk\n(Shared Device)'));
    expect(find.textContaining('not available yet'), findsNothing);
    await tap(tester, find.text('Continue'));
    expect(calls, 1);
  });

  testWidgets('a second tap is ignored while the next screen is opening', (tester) async {
    var calls = 0;
    final gate = Completer<void>();
    await tester.pumpWidget(app(DeviceModeScreen(onContinue: () {
      calls++;
      return gate.future;
    })));
    await tap(tester, find.text('Continue'));
    await tap(tester, find.text('Continue'));
    expect(calls, 1);
    gate.complete();
  });

  testWidgets('fits small phones, tablet and landscape, also with large text', (tester) async {
    addTearDown(tester.view.reset);
    tester.view.devicePixelRatio = 1;
    for (final size in const [Size(320, 568), Size(393, 852), Size(800, 1280), Size(1280, 800)]) {
      for (final scale in [1.0, 1.5]) {
        tester.view.physicalSize = size;
        await tester.pumpWidget(app(MediaQuery(
          data: MediaQueryData(size: size, textScaler: TextScaler.linear(scale), disableAnimations: true),
          child: DeviceModeScreen(onContinue: () async {}),
        )));
        expect(tester.takeException(), isNull, reason: '$size x$scale');
        await tester.pumpWidget(const SizedBox());
      }
    }
  });
}
