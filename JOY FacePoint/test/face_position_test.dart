import 'package:flutter_test/flutter_test.dart';
import 'package:joy_facepoint/core/services/face_position.dart';

/// A face centred at (cx, cy), [w] wide, in a 480x640 upright frame.
DetectedFace face({double cx = 0.5, double cy = 0.5, double w = 0.5, double noseShift = 0}) => (
  left: cx - w / 2,
  top: cy - w / 2,
  right: cx + w / 2,
  bottom: cy + w / 2,
  points: [
    (cx - w / 4, cy - w / 8),
    (cx + w / 4, cy - w / 8),
    (cx + noseShift, cy),
    (cx - w / 6, cy + w / 5),
    (cx + w / 6, cy + w / 5),
  ],
);

FaceFrame frame(List<DetectedFace> faces, {double brightness = 120}) =>
    (width: 480, height: 640, brightness: brightness, faces: faces);

void main() {
  test('one centred, straight face of the right size is ready', () {
    expect(assess(frame([face()])), FaceHint.ready);
  });

  test('each problem gets its own hint', () {
    for (final (f, hint) in [
      (frame([]), FaceHint.none),
      (frame([], brightness: 10), FaceHint.dark),
      (frame([face()], brightness: 250), FaceHint.bright),
      (frame([face(), face(cx: 0.2)]), FaceHint.multiple),
      (frame([face(w: 0.2)]), FaceHint.closer),
      (frame([face(w: 0.9)]), FaceHint.back),
      (frame([face(cx: 0.75)]), FaceHint.center),
      (frame([face(cy: 0.8)]), FaceHint.center),
      (frame([face(noseShift: 0.1)]), FaceHint.straight),
    ]) {
      expect(assess(f), hint, reason: '$hint');
    }
  });

  test('ready only after consecutive good frames, and any bad frame restarts', () {
    final steady = Steadiness(needed: 3);
    expect([steady.add(FaceHint.ready), steady.add(FaceHint.ready)], [false, false]);
    expect(steady.add(FaceHint.none), false);
    expect([steady.add(FaceHint.ready), steady.add(FaceHint.ready), steady.add(FaceHint.ready)], [false, false, true]);
  });

  test('a message changes only when two frames agree', () {
    final steady = Steadiness();
    steady.add(FaceHint.closer);
    expect(steady.shown, FaceHint.none);
    steady.add(FaceHint.closer);
    expect(steady.shown, FaceHint.closer);
    steady.add(FaceHint.center);
    expect(steady.shown, FaceHint.closer);
  });
}
