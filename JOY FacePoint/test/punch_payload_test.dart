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
    expect(syncOutcome(201, {'status': 'SUCCESS', 'employee_id': 'e1'}).status, SyncStatus.synced);
    expect(syncOutcome(201, {'status': 'SUCCESS', 'employee_id': null}).status, SyncStatus.flagged);
    expect(syncOutcome(200, {'status': 'DEDUPLICATED'}).status, SyncStatus.flagged);
    expect(syncOutcome(500, {}).status, SyncStatus.pending);
    expect(syncOutcome(200, {}).status, SyncStatus.pending);
  });
}
