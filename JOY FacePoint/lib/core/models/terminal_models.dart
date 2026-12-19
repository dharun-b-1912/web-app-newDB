enum TerminalMode {
  factoryKiosk('KIOSK', 'Mode A — Factory Kiosk (1:N)'),
  assignedDevice('ASSIGNED_DEVICE', 'Mode B — Assigned Device (1:1)');

  final String code;
  final String label;
  const TerminalMode(this.code, this.label);
}

enum AttendanceAction {
  checkIn('CHECK_IN', 'Check-In'),
  checkOut('CHECK_OUT', 'Check-Out'),
  breakStart('BREAK_START', 'Break Start'),
  breakEnd('BREAK_END', 'Break End');

  final String code;
  final String label;
  const AttendanceAction(this.code, this.label);
}

/// How this Android device is used, chosen on screen 02.
enum DeviceMode {
  factoryKiosk('factory_kiosk', 'Factory Kiosk'),
  assignedDevice('assigned_device', 'Assigned Device');

  final String value;
  final String label;
  const DeviceMode(this.value, this.label);

  static DeviceMode? parse(Object? value) => values.where((m) => m.value == value).firstOrNull;
}

enum SyncStatus {
  pending('PENDING'),
  synced('SYNCED'),
  flagged('FLAGGED');

  final String code;
  const SyncStatus(this.code);
}

class TerminalConfig {
  final String organizationId;
  final String organizationName;
  final String terminalId;
  final String serialNumber;
  final String workLocationName;
  final TerminalMode mode;
  final bool livenessRequired;
  final double livenessThreshold;

  const TerminalConfig({
    this.organizationId = '',
    this.organizationName = 'Terminal not set up',
    this.terminalId = '',
    this.serialNumber = '',
    this.workLocationName = 'No work location',
    this.mode = TerminalMode.factoryKiosk,
    this.livenessRequired = true,
    this.livenessThreshold = 0.80,
  });
}

class ScopedEmployeeTemplate {
  final String employeeId;
  final String employeeCode;
  final String displayName;
  final String punchPin;
  final String shiftName;
  final String shiftTiming;
  final String modelVersion;
  final List<List<double>> embeddings;

  const ScopedEmployeeTemplate({
    required this.employeeId,
    required this.employeeCode,
    required this.displayName,
    required this.punchPin,
    required this.shiftName,
    required this.shiftTiming,
    required this.modelVersion,
    required this.embeddings,
  });

  factory ScopedEmployeeTemplate.fromJson(Map<String, dynamic> j) => ScopedEmployeeTemplate(
        employeeId: j['employeeId'] as String,
        employeeCode: j['employeeCode'] as String,
        displayName: j['displayName'] as String,
        punchPin: j['punchPin'] as String,
        shiftName: j['shiftName'] as String,
        shiftTiming: j['shiftTiming'] as String,
        modelVersion: j['modelVersion'] as String,
        embeddings: [
          for (final e in j['embeddings'] as List) [for (final n in e as List) (n as num).toDouble()],
        ],
      );

  Map<String, dynamic> toJson() => {
        'employeeId': employeeId,
        'employeeCode': employeeCode,
        'displayName': displayName,
        'punchPin': punchPin,
        'shiftName': shiftName,
        'shiftTiming': shiftTiming,
        'modelVersion': modelVersion,
        'embeddings': embeddings,
      };
}

class FaceVerificationEvidence {
  final String employeeId;
  final String employeeCode;
  final String employeeName;
  final String punchPin;
  final String shiftName;
  final String shiftTiming;
  final double similarityScore;
  final double livenessScore;
  final bool qualityPassed;
  final String modelVersion;
  final String challengePrompt;

  const FaceVerificationEvidence({
    required this.employeeId,
    required this.employeeCode,
    required this.employeeName,
    required this.punchPin,
    required this.shiftName,
    required this.shiftTiming,
    required this.similarityScore,
    required this.livenessScore,
    required this.qualityPassed,
    required this.modelVersion,
    required this.challengePrompt,
  });
}

class OfflineAttendanceEvent {
  final String eventId;
  final int monotonicSeq;
  final String organizationId;
  final String terminalId;
  final String employeeId;
  final String employeeCode;
  final String employeeName;
  final String punchPin;
  final AttendanceAction action;
  final String capturedAtIso;
  final double similarityScore;
  final double livenessScore;
  final String modelVersion;
  final bool isOfflineCaptured;
  final String confidenceLevel;
  final String payloadSignature;
  final SyncStatus syncStatus;
  final String? syncNote;

  const OfflineAttendanceEvent({
    required this.eventId,
    required this.monotonicSeq,
    required this.organizationId,
    required this.terminalId,
    required this.employeeId,
    required this.employeeCode,
    required this.employeeName,
    required this.punchPin,
    required this.action,
    required this.capturedAtIso,
    required this.similarityScore,
    required this.livenessScore,
    required this.modelVersion,
    required this.isOfflineCaptured,
    required this.confidenceLevel,
    required this.payloadSignature,
    required this.syncStatus,
    this.syncNote,
  });

  Map<String, dynamic> toDbMap() => {
        'event_id': eventId,
        'monotonic_seq': monotonicSeq,
        'organization_id': organizationId,
        'terminal_id': terminalId,
        'employee_id': employeeId,
        'employee_code': employeeCode,
        'employee_name': employeeName,
        'punch_pin': punchPin,
        'action': action.code,
        'captured_at': capturedAtIso,
        'similarity_score': similarityScore,
        'liveness_score': livenessScore,
        'model_version': modelVersion,
        'is_offline_captured': isOfflineCaptured ? 1 : 0,
        'confidence_level': confidenceLevel,
        'payload_signature': payloadSignature,
        'sync_status': syncStatus.code,
        'sync_note': syncNote,
      };

  factory OfflineAttendanceEvent.fromDbMap(Map<String, dynamic> m) {
    return OfflineAttendanceEvent(
      eventId: m['event_id'] as String,
      monotonicSeq: m['monotonic_seq'] as int,
      organizationId: m['organization_id'] as String,
      terminalId: m['terminal_id'] as String,
      employeeId: m['employee_id'] as String,
      employeeCode: m['employee_code'] as String,
      employeeName: m['employee_name'] as String,
      punchPin: m['punch_pin'] as String,
      action: AttendanceAction.values.firstWhere(
        (a) => a.code == m['action'],
        orElse: () => AttendanceAction.checkIn,
      ),
      capturedAtIso: m['captured_at'] as String,
      similarityScore: (m['similarity_score'] as num).toDouble(),
      livenessScore: (m['liveness_score'] as num).toDouble(),
      modelVersion: m['model_version'] as String,
      isOfflineCaptured: (m['is_offline_captured'] as int) == 1,
      confidenceLevel: m['confidence_level'] as String,
      payloadSignature: m['payload_signature'] as String,
      syncStatus: SyncStatus.values.firstWhere(
        (s) => s.code == m['sync_status'],
        orElse: () => SyncStatus.pending,
      ),
      syncNote: m['sync_note'] as String?,
    );
  }
}

/// What the server said about a punch it stored.
class PunchConfirmation {
  final String reference;

  /// The stored punch time. The server keeps the time the kiosk sent; it does not stamp its own.
  final DateTime recordedAt;

  /// The server's attendance status for the day, or null when it returned none.
  final String? status;
  final int? lateMinutes;
  final String? shiftCode;

  /// Departures only: minutes from check-in to check-out, before break deductions.
  final int? workedMinutes;

  /// Breaks only: the category the server stored. No kiosk service returns one yet.
  final String? breakType;

  /// Break end only, all as `fn_record_break_event` returns them: `started_at`, `duration_minutes`,
  /// `exceeds_limit` and `work_state`. Here [recordedAt] is `ended_at`.
  final DateTime? breakStartedAt;
  final int? durationMinutes;
  final bool? exceededLimit;
  final String? workState;

  /// Departures only: minutes before the shift end, as the existing `attendance_daily.early_exit_minutes` holds them.
  /// `biometric-punch-ingestion` does not return it yet, so only the preview fills this in.
  final int? earlyExitMinutes;

  bool get early => (earlyExitMinutes ?? 0) > 0;

  /// The server's own word for a late check-in: minutes after the shift start, or status LATE.
  bool get late => (lateMinutes ?? 0) > 0 || status == 'LATE';

  const PunchConfirmation({
    required this.reference,
    required this.recordedAt,
    this.status,
    this.lateMinutes,
    this.shiftCode,
    this.workedMinutes,
    this.breakType,
    this.breakStartedAt,
    this.durationMinutes,
    this.exceededLimit,
    this.workState,
    this.earlyExitMinutes,
  });
}

/// What one scan produced. [status] is null when nothing was recorded.
/// Why a scan recorded nothing.
enum Refusal { unknownFace, liveness, quality, other }

class ScanResult {
  final AttendanceAction action;
  final SyncStatus? status;
  final String message;
  final DateTime at;
  final String name;
  final String code;
  final String shift;
  final String department;
  final List<(String, String)> extra;
  final Refusal refusal;

  /// Only for a punch the server has just acknowledged.
  final PunchConfirmation? confirmation;

  const ScanResult({
    required this.action,
    required this.status,
    required this.message,
    required this.at,
    this.name = '',
    this.code = '',
    this.shift = '',
    this.department = '',
    this.extra = const [],
    this.refusal = Refusal.other,
    this.confirmation,
  });

  const ScanResult.refused(AttendanceAction action, String message, DateTime at, {Refusal refusal = Refusal.other})
      : this(action: action, status: null, message: message, at: at, refusal: refusal);

  ScanResult withStatus(SyncStatus status, String message) =>
      ScanResult(
        action: action,
        status: status,
        message: message,
        at: at,
        name: name,
        code: code,
        shift: shift,
        department: department,
        extra: extra,
        confirmation: confirmation,
      );
}
