import 'package:flutter_test/flutter_test.dart';
import 'package:joy_facepoint/core/models/terminal_models.dart';
import 'package:joy_facepoint/core/services/punch_payload.dart';

void main() {
  test('sends the direction the punch function understands', () {
    expect(punchDirection(AttendanceAction.checkIn), 'IN');
    expect(punchDirection(AttendanceAction.checkOut), 'OUT');
    expect(punchDirection(AttendanceAction.breakStart), isNull);
    expect(punchDirection(AttendanceAction.breakEnd), isNull);
  });

  test('only a stored, linked punch counts as synced', () {
    expect(syncOutcome(201, {'status': 'SUCCESS', 'employee_id': 'e1'}, 'e1').status, SyncStatus.synced);
    expect(syncOutcome(201, {'status': 'SUCCESS', 'employee_id': null}, 'e1').status, SyncStatus.flagged);
    expect(syncOutcome(200, {'status': 'DEDUPLICATED'}, 'e1').status, SyncStatus.flagged);
    expect(syncOutcome(500, {}, 'e1').status, SyncStatus.pending);
    expect(syncOutcome(200, {}, 'e1').status, SyncStatus.pending);
    expect(syncOutcome(201, {'status': 'SUCCESS', 'employee_id': 'e2'}, 'e1').status, SyncStatus.flagged);
  });

  test('a check-in the server counted as a check-out is not shown as a check-in', () {
    final body = {
      'status': 'SUCCESS',
      'employee_id': 'e1',
      'daily_outcome': {'status': 'PRESENT', 'totalWorkMinutes': 300},
    };
    expect(syncOutcome(201, body, 'e1', direction: 'IN').status, SyncStatus.flagged);
    expect(syncOutcome(201, body, 'e1', direction: 'OUT').status, SyncStatus.synced);
  });

  test('a check-out the server counted as a check-in is not shown as a check-out', () {
    final body = {
      'status': 'SUCCESS',
      'employee_id': 'e1',
      'daily_outcome': {'status': 'LATE', 'lateMinutes': 0},
    };
    expect(syncOutcome(201, body, 'e1', direction: 'OUT').status, SyncStatus.flagged);
    expect(syncOutcome(201, body, 'e1', direction: 'IN').status, SyncStatus.synced);
  });

  test('reads the worked minutes of a departure', () {
    final got = punchConfirmation({
      'punch_id': 'p',
      'punch_time': '2026-12-14T12:30:00Z',
      'daily_outcome': {'status': 'PRESENT', 'totalWorkMinutes': 510},
    })!;
    expect(got.workedMinutes, 510);
  });

  test('reads the confirmation the server returns', () {
    final got = punchConfirmation({
      'punch_id': 'punch-9',
      'punch_time': '2026-12-14T04:12:00.000Z',
      'daily_outcome': {'status': 'LATE', 'lateMinutes': 12, 'shiftCode': 'GEN-01'},
    })!;
    expect(got.reference, 'punch-9');
    expect(got.recordedAt, DateTime.utc(2026, 12, 14, 4, 12).toLocal());
    expect((got.status, got.lateMinutes, got.shiftCode), ('LATE', 12, 'GEN-01'));
    expect(punchConfirmation({'punch_id': 'p', 'punch_time': '2026-12-14T04:12:00Z', 'daily_outcome': null})!.status, isNull);
    expect(punchConfirmation({'punch_time': '2026-12-14T04:12:00Z'}), isNull);
    expect(punchConfirmation({'punch_id': 'p', 'punch_time': 'soon'}), isNull);
  });
}
