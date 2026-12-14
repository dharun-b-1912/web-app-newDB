import '../models/terminal_models.dart';

/// `biometric-punch-ingestion` only knows IN and OUT; breaks are not sent.
String? punchDirection(AttendanceAction action) => switch (action) {
      AttendanceAction.checkIn => 'IN',
      AttendanceAction.checkOut => 'OUT',
      AttendanceAction.breakStart || AttendanceAction.breakEnd => null,
    };

({SyncStatus status, String note}) syncOutcome(int httpStatus, Map<String, dynamic> body) {
  if (httpStatus >= 200 && httpStatus < 300) {
    if (body['status'] == 'DEDUPLICATED') {
      return (status: SyncStatus.flagged, note: 'Server ignored it as a duplicate within 60 seconds');
    }
    if (body['status'] == 'SUCCESS') {
      return body['employee_id'] == null
          ? (status: SyncStatus.flagged, note: 'Stored, but not linked to an employee')
          : (status: SyncStatus.synced, note: 'Accepted by the server');
    }
  }
  return (status: SyncStatus.pending, note: 'Server did not accept it (HTTP $httpStatus)');
}
