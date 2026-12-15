import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:joy_facepoint/main.dart';
import 'package:shared_preferences/shared_preferences.dart';

/// Reduced motion, so looping glows do not keep pumpAndSettle waiting.
void still(WidgetTester tester) {
  tester.platformDispatcher.accessibilityFeaturesTestValue = const FakeAccessibilityFeatures(disableAnimations: true);
  addTearDown(tester.platformDispatcher.clearAccessibilityFeaturesTestValue);
}

Future<void> tapVisible(WidgetTester tester, Finder finder) async {
  await tester.ensureVisible(finder);
  await tester.tap(finder);
  await tester.pumpAndSettle();
}

void main() {
  setUp(() => SharedPreferences.setMockInitialValues({}));

  testWidgets('a new device opens on welcome, verify opens key entry, back returns', (tester) async {
    still(tester);
    await tester.pumpWidget(const JoyFacePointApp(preview: false));
    await tester.pump(const Duration(seconds: 11)); // startup gives up on calls no test host answers
    await tester.pumpAndSettle();
    expect(find.text('Scan your face\nfor attendance'), findsNothing);
    await tapVisible(tester, find.text('Already registered? Verify Device'));
    expect(find.text('Terminal key'), findsOneWidget);
    await tester.binding.handlePopRoute();
    await tester.pumpAndSettle();
    expect(find.bySemanticsLabel('JOY FacePoint. AI face attendance and access'), findsOneWidget);
    await tapVisible(tester, find.byTooltip('Settings'));
    expect(find.text('Terminal tools'), findsOneWidget);
  });

  testWidgets('preview walks welcome, device mode, home, scan, result and back', (tester) async {
    still(tester);
    await tester.pumpWidget(const JoyFacePointApp(preview: true));
    await tester.pumpAndSettle();
    await tapVisible(tester, find.text('Start Device Setup'));
    expect(find.text('Choose Device Mode'), findsOneWidget);
    await tester.binding.handlePopRoute();
    await tester.pumpAndSettle();
    await tapVisible(tester, find.text('Start Device Setup'));
    await tapVisible(tester, find.text('Factory Kiosk'));
    await tapVisible(tester, find.text('Continue'));
    expect(find.text('Register Your Device'), findsOneWidget);
    await tapVisible(tester, find.text('Register using QR Code'));
    expect(find.text('Scan Registration QR'), findsOneWidget);
    await tapVisible(tester, find.text('Enter Registration Code Manually'));
    await tapVisible(tester, find.text('Show sample success screen'));
    expect(find.text('Device Registered Successfully!'), findsOneWidget);
    expect(find.text('Preview sample: nothing was registered.'), findsOneWidget);
    await tapVisible(tester, find.text('Continue to Factory Setup'));
    expect(find.text('Factory Setup'), findsOneWidget);
    await tapVisible(tester, find.text('Confirm & Continue'));
    expect(find.text('Shift & Policy Setup'), findsOneWidget);
    await tapVisible(tester, find.text('Confirm & Continue'));
    expect(find.text('Sync Settings & Review'), findsOneWidget);
    await tapVisible(tester, find.text('Complete Device Setup'));
    await tapVisible(tester, find.text('Continue to Employee Enrollment'));
    expect(find.text('Employee Enrollment'), findsOneWidget);
    await tester.scrollUntilVisible(find.text('Go to kiosk'), 200, scrollable: find.byType(Scrollable).first);
    await tapVisible(tester, find.text('Go to kiosk'));
    await tapVisible(tester, find.text('Check-In'));
    await tapVisible(tester, find.text('Start Face Scan'));
    await tapVisible(tester, find.text('Continue (preview)'));
    await tapVisible(tester, find.text('Continue (preview)'));
    await tapVisible(tester, find.text('Continue (preview)'));
    await tapVisible(tester, find.text('Continue to Check-In'));
    expect(find.text('Check-In Successful!'), findsOneWidget);
    expect(find.text('Preview: sample data. Nothing was recorded.'), findsOneWidget);
    await tester.pump(const Duration(seconds: 11));
    await tester.pumpAndSettle();
    expect(find.text('Ready to Scan'), findsOneWidget);
  });

  testWidgets('each attendance result route opens its own confirmation', (tester) async {
    still(tester);
    await tester.pumpWidget(const JoyFacePointApp(preview: true));
    await tester.pumpAndSettle();
    for (final (route, title) in [
      ('/check-in-success', 'Check-In Successful!'),
      ('/check-out-success', 'Check-Out Successful!'),
      ('/break-started', 'Break Started'),
      ('/break-ended', 'Break Ended'),
      ('/late-arrival', 'Late Arrival'),
      ('/early-departure', 'Early Departure'),
    ]) {
      tester.state<NavigatorState>(find.byType(Navigator).first).pushNamed(route);
      await tester.pumpAndSettle();
      expect(find.text(title), findsOneWidget, reason: route);
      await tapVisible(tester, find.text('Done'));
    }
  });
}
