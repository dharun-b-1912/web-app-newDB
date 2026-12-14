// Sample data for preview mode and screenshots only. Production screens never read this file.
import '../core/models/terminal_models.dart';
import 'result_screen.dart';

const previewOrganization = 'Sample Factory';
const previewLocation = 'Main Plant, Gate 01';
final previewNow = DateTime(2026, 5, 1, 9, 2);

ScanResult previewResult(AttendanceAction action) => ScanResult(
      action: action,
      status: SyncStatus.synced,
      message: 'Preview only: nothing was recorded',
      at: previewNow,
      name: 'Ramesh Kumar',
      code: 'EMP10234',
      shift: '09:00 AM - 06:00 PM',
    );
