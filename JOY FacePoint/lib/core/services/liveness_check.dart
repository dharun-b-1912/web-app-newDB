/// Decides from on-device photo results whether a live person is in front of the kiosk.
///
/// This runs on the device only (MiniFASNetV2). The server neither checks nor records it.
library;

/// What a passing check keeps for the identity step: held in memory, used once, briefly.
typedef LivenessEvidence = ({List<double> embedding, double score, String modelVersion, DateTime at});

enum LivenessState { checking, noFace, accepted, rejected, unavailable }

const evidenceLife = Duration(seconds: 30);

bool isFresh(LivenessEvidence evidence, DateTime now) => now.difference(evidence.at) <= evidenceLife;

class LivenessCheck {
  /// False only when the terminal's policy turns liveness off.
  final bool required;
  final double threshold;

  /// Live photos needed in a row, and low scores allowed before rejecting.
  final int passes, tries;
  LivenessCheck({required this.required, required this.threshold, this.passes = 2, this.tries = 5});

  LivenessEvidence? evidence;
  int _passed = 0, _failed = 0;

  LivenessState add(Map<String, dynamic> shot) {
    // The engine names its model in every answer it actually produced.
    final model = shot['modelVersion'] as String?;
    if (model == null) return LivenessState.unavailable;
    final embedding = [for (final n in (shot['embedding'] as List?) ?? const []) (n as num).toDouble()];
    if (shot['qualityOk'] != true || shot['faceCount'] != 1 || embedding.isEmpty) {
      _passed = 0;
      return LivenessState.noFace;
    }
    final score = (shot['livenessScore'] as num?)?.toDouble() ?? 0;
    if (required && score < threshold) {
      _passed = 0;
      return ++_failed >= tries ? LivenessState.rejected : LivenessState.checking;
    }
    if (++_passed < (required ? passes : 1)) return LivenessState.checking;
    evidence = (embedding: embedding, score: score, modelVersion: model, at: DateTime.now());
    return LivenessState.accepted;
  }
}
