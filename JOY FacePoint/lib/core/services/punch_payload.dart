import '../models/terminal_models.dart';

/// `biometric-punch-ingestion` only knows IN and OUT; breaks are not sent.
String? punchDirection(AttendanceAction action) => switch (action) {
      AttendanceAction.checkIn => 'IN',
      AttendanceAction.checkOut => 'OUT',
      AttendanceAction.breakStart || AttendanceAction.breakEnd => null,
    };

({SyncStatus status, String note}) syncOutcome(int httpStatus, Map<String, dynamic> body, String employeeId) {
  if (httpStatus >= 200 && httpStatus < 300) {
    if (body['status'] == 'DEDUPLICATED') {
      return (status: SyncStatus.flagged, note: 'Server already has a punch for this person within 60 seconds');
    }
    if (body['status'] == 'SUCCESS') {
      final linked = body['employee_id'];
      if (linked == null) return (status: SyncStatus.flagged, note: 'Stored, but not linked to an employee');
      if (linked != employeeId) return (status: SyncStatus.flagged, note: 'Stored against a different employee');
      return (status: SyncStatus.synced, note: 'Accepted by the server');
    }
  }
  return (status: SyncStatus.pending, note: 'Server did not accept it (HTTP $httpStatus)');
}
