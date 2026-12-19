import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:joy_facepoint/ui/liveness_failed_screen.dart';
import 'package:joy_facepoint/ui/theme.dart';

Future<void> show(WidgetTester tester, List<String> log) => tester.pumpWidget(
  MaterialApp(
    theme: facePointTheme(),
    builder: (context, c) => MediaQuery(data: MediaQuery.of(context).copyWith(disableAnimations: true), child: c!),
    home: LivenessFailedScreen(
      action: 'Check-In',
      location: 'Main Plant',
      preview: false,
      onRetry: () => log.add('retry'),
      onCancel: () => log.add('cancel'),
    ),
  ),
);

void main() {
  testWidgets('says liveness was not completed, that the identity is unverified and nothing was recorded', (tester) async {
    await show(tester, []);
    for (final text in [
      'Liveness Verification Failed',
      "We couldn't complete the live-face verification. Please position yourself correctly and try again.",
      'Verification Not Completed',
      'Liveness Check',
      'Not Completed',
      'Your identity has not been verified yet. No attendance was recorded.',
      'Retry Available',
      'Try Again',
    ]) {
      expect(find.text(text), findsOneWidget, reason: text);
    }
  });

  testWidgets('shows no score, nonce or accusation, and asks for no movement the check does not use', (tester) async {
    await show(tester, []);
    expect(find.textContaining(RegExp(r'\d+(\.\d+)?\s?%|score|nonce|confidence|challenge id', caseSensitive: false)), findsNothing);
    for (final word in ['fraud', 'fake', 'spoof', 'unauthorized', 'blink', 'turn your head']) {
      expect(find.textContaining(RegExp(word, caseSensitive: false)), findsNothing, reason: word);
    }
    expect(find.textContaining(RegExp(r'attempts? (left|remaining)', caseSensitive: false)), findsNothing);
  });

  testWidgets('gives liveness and camera guidance', (tester) async {
    await show(tester, []);
    await tester.scrollUntilVisible(find.text('Camera and surroundings'), 200, scrollable: find.byType(Scrollable).first);
    expect(find.text('Look directly at the camera.'), findsOneWidget);
    expect(find.text('Avoid strong light directly behind you.'), findsOneWidget);
  });

  testWidgets('Try Again retries once however fast it is tapped', (tester) async {
    final log = <String>[];
    await show(tester, log);
    await tester.ensureVisible(find.text('Try Again'));
    await tester.tap(find.text('Try Again'));
    await tester.tap(find.text('Try Again'), warnIfMissed: false);
    await tester.pump();
    expect(log, ['retry']);
  });

  testWidgets('assistance only points to a supervisor, and Back to Start cancels', (tester) async {
    final log = <String>[];
    await show(tester, log);
    await tester.ensureVisible(find.text('Get Assistance'));
    await tester.tap(find.text('Get Assistance'));
    await tester.pump();
    expect(find.text('Please contact your factory supervisor for assistance.'), findsOneWidget);
    expect(log, isEmpty);
    await tester.ensureVisible(find.text('Back to Start'));
    await tester.tap(find.text('Back to Start'));
    expect(log, ['cancel']);
  });

  testWidgets('an abandoned screen returns to idle', (tester) async {
    final log = <String>[];
    await show(tester, log);
    await tester.pump(const Duration(seconds: 46));
    expect(log, ['cancel']);
  });

  testWidgets('fits phones, tablets and landscape', (tester) async {
    addTearDown(tester.view.reset);
    tester.view.devicePixelRatio = 1;
    for (final size in const [Size(320, 568), Size(800, 1280), Size(1280, 800)]) {
      tester.view.physicalSize = size;
      await show(tester, []);
      await tester.pump(const Duration(milliseconds: 300));
      expect(tester.takeException(), isNull, reason: '$size');
      await tester.pumpWidget(const SizedBox());
    }
  });
}
