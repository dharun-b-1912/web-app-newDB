import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:joy_facepoint/main.dart';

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
  testWidgets('a device with no key opens on welcome and leads to key entry', (tester) async {
    still(tester);
    await tester.pumpWidget(const JoyFacePointApp(preview: false));
    await tester.pump(const Duration(seconds: 11)); // startup gives up on calls no test host answers
    await tester.pumpAndSettle();
    expect(find.text('Scan your face\nfor attendance'), findsNothing);
    await tapVisible(tester, find.text('Get Started'));
    expect(find.text('Terminal key'), findsOneWidget);
    expect(find.text('Sync'), findsOneWidget);
    expect(find.byType(BackButton), findsOneWidget);
  });

  testWidgets('preview mode walks welcome, home, scan, result and back', (tester) async {
    still(tester);
    await tester.pumpWidget(const JoyFacePointApp(preview: true));
    await tester.pumpAndSettle();
    await tapVisible(tester, find.text('Get Started'));
    await tapVisible(tester, find.text('Check-In'));
    await tapVisible(tester, find.byTooltip('Capture'));
    expect(find.text('Check-In Successful'), findsOneWidget);
    expect(find.text('Preview only: nothing was recorded'), findsOneWidget);
    await tester.pump(const Duration(seconds: 6));
    await tester.pumpAndSettle();
    expect(find.text('Scan your face\nfor attendance'), findsOneWidget);
  });
}
