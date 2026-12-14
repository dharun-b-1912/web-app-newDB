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

/// What the kiosk may say about the matched person before recording anything.
typedef VerifiedPerson = ({String name, String code, String shift, String? earlier, Duration remaining});

/// The latest punch this terminal holds for them today. It knows nothing of other terminals or the server.
OfflineAttendanceEvent? lastToday(List<OfflineAttendanceEvent> events, String employeeId, DateTime now) {
  DateTime at(OfflineAttendanceEvent e) => DateTime.parse(e.capturedAtIso).toLocal();
  OfflineAttendanceEvent? last;
  for (final e in events) {
    final when = at(e);
    if (e.employeeId != employeeId || when.year != now.year || when.month != now.month || when.day != now.day) continue;
    if (last == null || when.isAfter(at(last))) last = e;
  }
  return last;
}
