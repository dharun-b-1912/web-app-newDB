/// Where a detected face sits in the upright camera frame, and whether that is good enough to go on.
/// Detection only: this says nothing about who it is or whether they are live.
library;

/// Box and five landmarks (two eyes, nose, two mouth corners), all 0..1 of the frame.
typedef DetectedFace = ({double left, double top, double right, double bottom, List<(double, double)> points});
typedef FaceFrame = ({int width, int height, double brightness, List<DetectedFace> faces});

enum FaceHint {
  dark('Lighting is insufficient. Move to a brighter area.'),
  bright('The light is too strong. Move out of direct light.'),
  none('No face detected. Please look at the camera.'),
  multiple('Only one person should be in the scanning area.'),
  closer('Please move a little closer.'),
  back('Please move slightly away.'),
  center('Move your face into the center of the frame.'),
  straight('Please look directly at the camera.'),
  ready('Face detected. Hold still.');

  final String message;
  const FaceHint(this.message);
}

// Same brightness limits as the engine's photo check.
const _darkest = 35, _brightest = 235;
// Face width as a share of the frame's shorter side.
const _smallest = 0.30, _largest = 0.75;
// How far the face centre may sit from the frame centre.
const _offX = 0.15, _offY = 0.18;
// Nose offset from between the eyes, in eye distances: a rough head turn.
const _turn = 0.25;

FaceHint assess(FaceFrame frame) {
  if (frame.brightness < _darkest) return FaceHint.dark;
  if (frame.brightness > _brightest) return FaceHint.bright;
  if (frame.faces.isEmpty) return FaceHint.none;
  if (frame.faces.length > 1) return FaceHint.multiple;
  final face = frame.faces.single;
  final shorter = frame.width < frame.height ? frame.width : frame.height;
  final size = (face.right - face.left) * frame.width / shorter;
  if (size < _smallest) return FaceHint.closer;
  if (size > _largest) return FaceHint.back;
  if (((face.left + face.right) / 2 - 0.5).abs() > _offX || ((face.top + face.bottom) / 2 - 0.5).abs() > _offY) {
    return FaceHint.center;
  }
  final [(rightEyeX, _), (leftEyeX, _), (noseX, _), ...] = face.points;
  final eyes = (leftEyeX - rightEyeX).abs();
  if (eyes == 0 || (noseX - (leftEyeX + rightEyeX) / 2).abs() / eyes > _turn) return FaceHint.straight;
  return FaceHint.ready;
}

/// Turns noisy per-frame results into a steady message and a single "go".
class Steadiness {
  final int needed;
  Steadiness({this.needed = 5});

  FaceHint shown = FaceHint.none;
  FaceHint? _last;
  int _ready = 0;

  /// True once [needed] frames in a row were ready.
  bool add(FaceHint hint) {
    _ready = hint == FaceHint.ready ? _ready + 1 : 0;
    if (hint == _last) shown = hint;
    _last = hint;
    return _ready >= needed;
  }
}
