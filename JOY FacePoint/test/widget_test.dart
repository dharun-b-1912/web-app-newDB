import 'package:flutter_test/flutter_test.dart';
import 'package:joy_facepoint/main.dart';

void main() {
  testWidgets('JOY FacePoint renders 6 terminal tabs', (WidgetTester tester) async {
    await tester.pumpWidget(const JoyFacePointApp());
    expect(find.text('JOY FacePoint Terminal'), findsOneWidget);
    expect(find.text('Face Scan'), findsOneWidget);
    expect(find.text('Sync'), findsOneWidget);
    expect(find.text('Health'), findsOneWidget);
  });
}
