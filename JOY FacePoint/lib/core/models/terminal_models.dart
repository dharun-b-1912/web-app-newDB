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
  final bool offlineModeEnabled;
  final double livenessThreshold;
  final String? assignedEmployeeCode;

  const TerminalConfig({
    required this.organizationId,
    required this.organizationName,
    required this.terminalId,
    required this.serialNumber,
    required this.workLocationName,
    this.mode = TerminalMode.factoryKiosk,
    this.livenessRequired = true,
    this.offlineModeEnabled = true,
    this.livenessThreshold = 0.80,
    this.assignedEmployeeCode,
  });

  TerminalConfig copyWith({
    TerminalMode? mode,
    bool? livenessRequired,
    bool? offlineModeEnabled,
    String? assignedEmployeeCode,
  }) {
    return TerminalConfig(
      organizationId: organizationId,
      organizationName: organizationName,
      terminalId: terminalId,
      serialNumber: serialNumber,
      workLocationName: workLocationName,
      mode: mode ?? this.mode,
      livenessRequired: livenessRequired ?? this.livenessRequired,
      offlineModeEnabled: offlineModeEnabled ?? this.offlineModeEnabled,
      livenessThreshold: livenessThreshold,
      assignedEmployeeCode: assignedEmployeeCode ?? this.assignedEmployeeCode,
    );
  }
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
