import 'package:flutter_test/flutter_test.dart';
import 'package:joy_facepoint/main.dart';

void main() {
  testWidgets('starts on the kiosk home with scanning disabled until set up', (tester) async {
    await tester.pumpWidget(const JoyFacePointApp(preview: false));
    expect(find.text('JOY FacePoint'), findsOneWidget);
    expect(find.text('Terminal is not credentialed'), findsOneWidget);
  });

  testWidgets('the gear opens terminal tools with the key entry', (tester) async {
    await tester.pumpWidget(const JoyFacePointApp(preview: false));
    await tester.tap(find.byTooltip('Terminal tools'));
    await tester.pumpAndSettle();
    expect(find.text('Terminal key'), findsOneWidget);
    expect(find.text('Sync'), findsOneWidget);
    expect(find.text('Audit'), findsOneWidget);
  });

  testWidgets('preview mode walks home, scan, result and back', (tester) async {
    await tester.pumpWidget(const JoyFacePointApp(preview: true));
    await tester.tap(find.text('Check-In'));
    await tester.pumpAndSettle();
    await tester.tap(find.byTooltip('Capture'));
    await tester.pumpAndSettle();
    expect(find.text('Check-In Successful'), findsOneWidget);
    expect(find.text('Preview only: nothing was recorded'), findsOneWidget);
    await tester.pump(const Duration(seconds: 6));
    await tester.pumpAndSettle();
    expect(find.text('Scan your face\nfor attendance'), findsOneWidget);
  });
}
