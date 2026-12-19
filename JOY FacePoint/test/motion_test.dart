import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:joy_facepoint/ui/motion.dart';
import 'package:joy_facepoint/ui/theme.dart';

Widget app(Widget child, {bool still = false}) => MaterialApp(
      theme: facePointTheme(),
      builder: (context, c) => MediaQuery(data: MediaQuery.of(context).copyWith(disableAnimations: still), child: c!),
      home: child,
    );

void main() {
  test('pages move in over 300 ms and back over 250 ms', () {
    final builder = facePointTheme().pageTransitionsTheme.builders[TargetPlatform.android]!;
    expect(builder.transitionDuration, const Duration(milliseconds: 300));
    expect(builder.reverseTransitionDuration, const Duration(milliseconds: 250));
  });

  testWidgets('reduced motion shows content at once and stops the looping glow', (tester) async {
    await tester.pumpWidget(app(
      Column(children: [
        const Entrance(index: 3, child: Text('card')),
        ScanGlow(builder: (context, t) => Text('glow $t')),
      ]),
      still: true,
    ));
    expect(find.byType(FadeTransition).evaluate().where((e) => (e.widget as FadeTransition).opacity.value < 1), isEmpty);
    expect(tester.hasRunningAnimations, isFalse);
  });

  testWidgets('with motion on, the glow keeps running', (tester) async {
    await tester.pumpWidget(app(ScanGlow(builder: (context, t) => Text('$t'))));
    await tester.pump(const Duration(seconds: 3));
    expect(tester.hasRunningAnimations, isTrue);
  });

}
