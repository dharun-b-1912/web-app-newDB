import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:joy_facepoint/ui/face_mismatch_screen.dart';
import 'package:joy_facepoint/ui/theme.dart';

Future<void> show(WidgetTester tester, List<String> log, {bool preview = false}) => tester.pumpWidget(
  MaterialApp(
    theme: facePointTheme(),
    builder: (context, c) => MediaQuery(data: MediaQuery.of(context).copyWith(disableAnimations: true), child: c!),
    home: FaceMismatchScreen(
      action: 'Check-In',
      location: 'Main Plant',
      preview: preview,
      onRetry: () => log.add('retry'),
      onCancel: () => log.add('cancel'),
    ),
  ),
);

void main() {
  testWidgets('says the face was not matched, that nothing was recorded, and shows no number', (tester) async {
    await show(tester, []);
    for (final text in [
      'Face Not Matched',
      "We couldn't verify your identity. Please adjust your position and try again.",
      'Identity Verification Unsuccessful',
      'Not Matched',
      'No attendance was recorded.',
      'Retry Available',
      'Try Again',
    ]) {
      expect(find.text(text), findsOneWidget, reason: text);
    }
    expect(find.textContaining(RegExp(r'\d+(\.\d+)?\s?%|score|similar|confidence', caseSensitive: false)), findsNothing);
    for (final accusing in ['fraud', 'fake', 'unauthorized', 'invalid', 'spoof']) {
      expect(find.textContaining(RegExp(accusing, caseSensitive: false)), findsNothing, reason: accusing);
    }
  });

  testWidgets('gives positioning and lighting guidance', (tester) async {
    await show(tester, []);
    await tester.scrollUntilVisible(find.text('Lighting'), 200, scrollable: find.byType(Scrollable).first);
    expect(find.text('Look directly at the camera.'), findsOneWidget);
    expect(find.text('Avoid strong light directly behind you.'), findsOneWidget);
  });

  testWidgets('claims no cause and no remaining-attempt count the server did not give', (tester) async {
    await show(tester, []);
    expect(find.textContaining(RegExp(r'attempts? (left|remaining)', caseSensitive: false)), findsNothing);
    expect(find.textContaining('because'), findsNothing);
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

  testWidgets('Get Assistance only points to a supervisor, and Back to Start cancels', (tester) async {
    final log = <String>[];
    await show(tester, log);
    await tester.ensureVisible(find.text('Get Assistance'));
    await tester.tap(find.text('Get Assistance'));
    await tester.pump();
    expect(find.text('Please ask your factory supervisor for assistance.'), findsOneWidget);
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
