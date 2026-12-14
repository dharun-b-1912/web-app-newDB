import 'dart:convert';

import '../models/terminal_models.dart';
import 'registration_service.dart';
import 'roster_service.dart';

typedef ShiftToday = ({String name, String timing, int employees});

typedef Policy = ({
  String name,
  String? description,
  String? effectiveFrom,
  String? appliesTo,

  /// Rule group to rule name to stored value.
  Map<String, Map<String, String>> rules,
});

/// The `setup` answer of `facepoint-roster`. Read-only: rosters and policies belong to JOY PeopleHR.
class AttendanceSetup {
  final Map<String, dynamic> json;
  const AttendanceSetup(this.json);

  String? get timezone => json['timezone'] as String?;
  int get staff => (json['staff'] as num?)?.toInt() ?? 0;

  List<ShiftToday> get shifts => [
    for (final s in (json['shifts'] as List?) ?? const [])
      (name: '${s['name']}', timing: '${s['timing'] ?? ''}', employees: (s['employees'] as num).toInt()),
  ];

  List<Policy> get policies => [
    for (final p in (json['policies'] as List?) ?? const [])
      (
        name: '${p['name']}',
        description: p['description'] as String?,
        effectiveFrom: p['effectiveFrom'] as String?,
        appliesTo: p['appliesTo'] as String?,
        rules: {
          for (final group in ((p['rules'] as Map?) ?? const {}).entries)
            '${group.key}': {for (final r in (group.value as Map).entries) '${r.key}': '${r.value}'},
        },
      ),
  ];

  bool sameAs(AttendanceSetup other) => jsonEncode(json) == jsonEncode(other.json);
}

/// What screen 07 shows.
typedef SetupData = ({FactoryAssignment factory, AttendanceSetup setup});

/// Sends one server action, turning its failures into a [RegistrationError].
/// [fetch] is null when the build has no server configured.
Future<Map<String, dynamic>> askServer(String key, {required Fetch? fetch}) async {
  if (key.isEmpty) throw const RegistrationError(RegistrationFailure.notRegistered);
  if (fetch == null) throw const RegistrationError(RegistrationFailure.notConfigured);
  try {
    return await fetch(key);
  } on RosterException catch (e) {
    throw RegistrationError(switch (e.status) {
      401 => RegistrationFailure.rejected,
      0 => RegistrationFailure.offline,
      // 400: a deployed function that does not know this action yet.
      400 || 404 => RegistrationFailure.unavailable,
      _ => RegistrationFailure.server,
    });
  }
}

/// [fetch] sends the `setup` action.
Future<AttendanceSetup> attendanceSetup(String key, {required Fetch? fetch}) async =>
    AttendanceSetup(await askServer(key, fetch: fetch));

/// True when [timing] ("start - end", 12 or 24 hour) ends on the next day.
bool isOvernight(String timing) {
  int? minutes(String text) {
    final m = RegExp(r'^\s*(\d{1,2}):(\d{2})(?::\d{2})?\s*([AaPp][Mm])?\s*$').firstMatch(text);
    if (m == null) return null;
    var hour = int.parse(m[1]!);
    final half = m[3]?.toUpperCase();
    if (half != null) hour = hour % 12 + (half == 'PM' ? 12 : 0);
    return hour * 60 + int.parse(m[2]!);
  }

  final parts = timing.split(' - ');
  if (parts.length != 2) return false;
  final start = minutes(parts[0]), end = minutes(parts[1]);
  return start != null && end != null && end < start;
}

/// What screen 08 shows about the local punch queue.
typedef SyncState = ({
  bool online,
  int pending,
  int synced,
  int review,
  DateTime? rosterAt,
  String? lastFailure,

  /// Why nobody could be matched right now, or null.
  String? offlineProblem,
});

/// [events] newest first.
SyncState syncState(
  List<OfflineAttendanceEvent> events, {
  required bool online,
  required DateTime? rosterAt,
  required String? offlineProblem,
}) {
  int count(SyncStatus s) => events.where((e) => e.syncStatus == s).length;
  // A pending row's note is either how it was captured or why a send failed.
  final failed = events.where(
    (e) => e.syncStatus == SyncStatus.pending && (e.syncNote?.startsWith(RegExp('Could not|Server ')) ?? false),
  );
  return (
    online: online,
    pending: count(SyncStatus.pending),
    synced: count(SyncStatus.synced),
    review: count(SyncStatus.flagged),
    rosterAt: rosterAt,
    lastFailure: failed.isEmpty ? null : failed.first.syncNote,
    offlineProblem: offlineProblem,
  );
}
