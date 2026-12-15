import '../models/terminal_models.dart';

/// `biometric-punch-ingestion` only knows IN and OUT; breaks are not sent.
String? punchDirection(AttendanceAction action) => switch (action) {
      AttendanceAction.checkIn => 'IN',
      AttendanceAction.checkOut => 'OUT',
      AttendanceAction.breakStart || AttendanceAction.breakEnd => null,
    };

({SyncStatus status, String note}) syncOutcome(int httpStatus, Map<String, dynamic> body, String employeeId,
    {String? direction}) {
  if (httpStatus >= 200 && httpStatus < 300) {
    if (body['status'] == 'DEDUPLICATED') {
      return (status: SyncStatus.flagged, note: 'Server already has a punch for this person within 60 seconds');
    }
    if (body['status'] == 'SUCCESS') {
      final linked = body['employee_id'];
      if (linked == null) return (status: SyncStatus.flagged, note: 'Stored, but not linked to an employee');
      if (linked != employeeId) return (status: SyncStatus.flagged, note: 'Stored against a different employee');
      // The server picks the direction itself: after 1 PM an IN punch closes an open day (it then has
      // work minutes), and an OUT punch with no check-in that day opens one (it then has late minutes).
      final outcome = body['daily_outcome'];
      if (direction == 'IN' && outcome is Map && outcome.containsKey('totalWorkMinutes')) {
        return (status: SyncStatus.flagged, note: 'Recorded, but the server counted it as a check-out. Ask HR to check.');
      }
      if (direction == 'OUT' && outcome is Map && outcome.containsKey('lateMinutes')) {
        return (status: SyncStatus.flagged, note: 'Recorded, but the server counted it as a check-in. Ask HR to check.');
      }
      return (status: SyncStatus.synced, note: 'Accepted by the server');
    }
  }
  return (status: SyncStatus.pending, note: 'Server did not accept it (HTTP $httpStatus)');
}

/// The stored punch in a success answer, or null when it cannot be identified.
PunchConfirmation? punchConfirmation(Map<String, dynamic> body) {
  final reference = body['punch_id'];
  final time = DateTime.tryParse('${body['punch_time']}');
  if (reference is! String || time == null) return null;
  final outcome = body['daily_outcome'];
  final daily = outcome is Map ? outcome : const {};
  return PunchConfirmation(
    reference: reference,
    recordedAt: time.toLocal(),
    status: daily['status'] as String?,
    lateMinutes: (daily['lateMinutes'] as num?)?.toInt(),
    shiftCode: daily['shiftCode'] as String?,
    workedMinutes: (daily['totalWorkMinutes'] as num?)?.toInt(),
  );
}
