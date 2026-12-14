import 'dart:math';

import '../models/terminal_models.dart';

// shortcut: both numbers are unvalidated; freeze them after the factory pilot.
const matchThreshold = 0.45;
const matchMargin = 0.05;
const rosterMaxAge = Duration(days: 7);

typedef MatchResult = ({ScopedEmployeeTemplate? employee, double score, String? refusal});

double cosine(List<double> a, List<double> b) {
  if (a.isEmpty || a.length != b.length) return 0;
  double dot = 0, na = 0, nb = 0;
  for (var i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  final denom = sqrt(na) * sqrt(nb);
  return denom > 0 ? dot / denom : 0;
}

MatchResult matchFace(List<double> probe, List<ScopedEmployeeTemplate> pool) {
  if (pool.isEmpty) return (employee: null, score: 0, refusal: 'No one is enrolled on this terminal');
  ScopedEmployeeTemplate? best;
  var bestScore = -1.0;
  var runnerUp = -1.0;
  for (final employee in pool) {
    final score = employee.embeddings.fold(-1.0, (s, e) => max(s, cosine(probe, e)));
    if (score > bestScore) {
      runnerUp = bestScore;
      bestScore = score;
      best = employee;
    } else {
      runnerUp = max(runnerUp, score);
    }
  }
  if (bestScore < matchThreshold) return (employee: null, score: bestScore, refusal: 'Unknown face');
  if (bestScore - runnerUp < matchMargin) return (employee: null, score: bestScore, refusal: 'Ambiguous match');
  return (employee: best, score: bestScore, refusal: null);
}

/// Expired when too old, or when the clock is behind a time this terminal has already seen.
bool rosterExpired(DateTime fetchedAt, DateTime now, [DateTime? lastSeen]) {
  // Five minutes of slack for ordinary network time corrections.
  if (lastSeen != null && now.isBefore(lastSeen.subtract(const Duration(minutes: 5)))) return true;
  final age = now.difference(fetchedAt);
  return age.isNegative || age > rosterMaxAge;
}
