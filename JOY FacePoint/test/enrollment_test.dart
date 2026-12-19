import 'package:flutter_test/flutter_test.dart';
import 'package:joy_facepoint/enrollment_screen.dart';

Map<String, dynamic> frame({int faces = 1, double liveness = 0.95, List<double> embedding = const [1, 0]}) => {
      'faceCount': faces,
      'qualityOk': true,
      'livenessScore': liveness,
      'embedding': embedding,
    };

void main() {
  test('a single live face is accepted', () {
    expect(captureProblem(frame(), []), isNull);
    expect(captureProblem(frame(), [[0.9, 0.1]]), isNull);
  });

  test('no face, two faces or a failed frame is refused', () {
    expect(captureProblem(frame(faces: 0), []), isNotNull);
    expect(captureProblem(frame(faces: 2), []), isNotNull);
    expect(captureProblem({'error': 'Too dark', 'faceCount': 0}, []), 'Too dark');
  });

  test('a likely spoof is refused', () {
    expect(captureProblem(frame(liveness: 0.5), []), 'Liveness check failed');
  });

  test('a different person mid-enrollment is refused', () {
    expect(captureProblem(frame(embedding: [0, 1]), [[1, 0]]), 'Not the same person');
  });
}
