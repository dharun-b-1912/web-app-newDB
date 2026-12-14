/// Who the held live face belongs to, among the staff synced to this terminal.
///
/// Matching happens on the device only: the server neither checks nor records it.
library;

import '../models/terminal_models.dart';
import 'face_matcher.dart';
import 'liveness_check.dart';

enum IdentityStatus { accepted, noLiveness, expired, unavailable, noReference, rejected, ambiguous }

typedef Identification = ({IdentityStatus status, String? detail, ScopedEmployeeTemplate? employee, double score});

Identification identify(
  LivenessEvidence? live,
  String? rosterProblem,
  List<ScopedEmployeeTemplate> roster,
  DateTime now,
) {
  Identification refused(IdentityStatus status, [String? detail]) =>
      (status: status, detail: detail, employee: null, score: 0);

  if (live == null) return refused(IdentityStatus.noLiveness);
  if (!isFresh(live, now)) return refused(IdentityStatus.expired);
  if (rosterProblem != null) return refused(IdentityStatus.unavailable, rosterProblem);
  // Templates from another model version are not comparable.
  final pool = roster.where((e) => e.modelVersion == live.modelVersion).toList();
  if (pool.isEmpty) return refused(IdentityStatus.noReference);
  final match = matchFace(live.embedding, pool);
  if (match.employee == null) {
    return refused(match.score < matchThreshold ? IdentityStatus.rejected : IdentityStatus.ambiguous);
  }
  return (status: IdentityStatus.accepted, detail: null, employee: match.employee, score: match.score);
}
