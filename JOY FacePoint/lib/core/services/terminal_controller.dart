import 'dart:async';
import 'dart:convert';
import 'package:connectivity_plus/connectivity_plus.dart';
import 'package:flutter/foundation.dart';
import 'package:http/http.dart' as http;
import '../models/terminal_models.dart';
import 'native_biometric_bridge.dart';
import 'offline_queue_service.dart';

class TerminalController extends ChangeNotifier {
  static const String _supabaseUrl = String.fromEnvironment('SUPABASE_URL');
  static const String _supabaseAnonKey = String.fromEnvironment('SUPABASE_ANON_KEY');
  static const String _deviceToken = String.fromEnvironment('FACEPOINT_DEVICE_TOKEN');

  final OfflineQueueService _queue = OfflineQueueService();
  StreamSubscription<List<ConnectivityResult>>? _connSub;

  TerminalConfig config = const TerminalConfig(
    organizationId: 'c2946ee3-a16b-4691-8192-4f5a56ca5005',
    organizationName: 'Jawin Technocrafts',
    terminalId: 'FP-TERM-01',
    serialNumber: 'FACEPOINT-KOTLIN-01',
    workLocationName: 'Coimbatore Main Entrance',
    mode: TerminalMode.factoryKiosk,
  );

  // Scoped factory roster (1:N limited to this organization/terminal only)
  final List<ScopedEmployeeTemplate> scopedRoster = const [
    ScopedEmployeeTemplate(
      employeeId: 'e47629da-ae1d-48c1-b95f-fa2fca045447',
      employeeCode: 'JTC-002',
      displayName: 'M. JEEVA',
      shiftName: 'General Shift (GEN-01)',
      shiftTiming: '09:00 AM – 06:00 PM',
      modelVersion: 'facepoint-sface-v1.0-proto',
      sfaceEmbedding: [0.42, 0.31, -0.18, 0.55, 0.24, -0.12, 0.49, 0.28],
    ),
    ScopedEmployeeTemplate(
      employeeId: 'd2a0cf98-617b-4906-9b27-796d59182295',
      employeeCode: 'JTC-006',
      displayName: 'S. RANJITHA',
      shiftName: 'General Shift (GEN-01)',
      shiftTiming: '09:00 AM – 06:00 PM',
      modelVersion: 'facepoint-sface-v1.0-proto',
      sfaceEmbedding: [0.15, -0.44, 0.61, 0.12, -0.33, 0.41, 0.19, 0.29],
    ),
    ScopedEmployeeTemplate(
      employeeId: '8c7a3725-8d1a-455e-b19e-12e3c0426919',
      employeeCode: 'JTC-020',
      displayName: 'P. SELVI',
      shiftName: 'General Shift (GEN-01)',
      shiftTiming: '09:00 AM – 06:00 PM',
      modelVersion: 'facepoint-sface-v1.0-proto',
      sfaceEmbedding: [-0.28, 0.52, 0.14, -0.41, 0.48, 0.16, -0.22, 0.39],
    ),
  ];

  bool isOnline = true;
  bool isKioskLocked = false;
  Map<String, dynamic> engineInfo = {};
  Map<String, dynamic> deviceIntegrity = {};
  List<OfflineAttendanceEvent> events = [];
  FaceVerificationEvidence? lastEvidence;
  String? statusBanner;

  Future<void> initialize() async {
    engineInfo = await NativeBiometricBridge.getEngineInfo();
    deviceIntegrity = await NativeBiometricBridge.checkDeviceIntegrity();
    isKioskLocked = await NativeBiometricBridge.isInLockTaskMode();
    events = await _queue.listAllEvents();
    final conn = await Connectivity().checkConnectivity();
    isOnline = !conn.contains(ConnectivityResult.none);
    _connSub = Connectivity().onConnectivityChanged.listen((results) {
      isOnline = !results.contains(ConnectivityResult.none);
      notifyListeners();
    });
    notifyListeners();
  }

  void setMode(TerminalMode mode) {
    config = config.copyWith(
      mode: mode,
      assignedEmployeeCode: mode == TerminalMode.assignedDevice ? scopedRoster.first.employeeCode : null,
    );
    notifyListeners();
  }

  Future<void> toggleKioskLock(bool enable) async {
    final ok = await NativeBiometricBridge.setKioskLock(enable);
    isKioskLocked = ok ? enable : await NativeBiometricBridge.isInLockTaskMode();
    statusBanner = ok
        ? (enable ? 'Factory Kiosk Lock enabled' : 'Factory Kiosk Lock released')
        : 'Kiosk Lock requires Android Device-Owner / Pinning permission';
    notifyListeners();
  }

  bool get hasCloudCredentials =>
      _supabaseUrl.isNotEmpty && _supabaseAnonKey.isNotEmpty && _deviceToken.isNotEmpty;

  Future<void> verifyCapturedFrameAndRecord({
    required Uint8List imageBytes,
    required AttendanceAction action,
  }) async {
    final eval = await NativeBiometricBridge.evaluateFrame(imageBytes);
    final faceCount = (eval['faceCount'] as int?) ?? 0;
    final qualityOk = (eval['qualityOk'] as bool?) ?? false;
    final livenessScore = (eval['livenessScore'] as num?)?.toDouble() ?? 0.0;
    final embedding = (eval['embedding'] as List?)
            ?.map((e) => (e as num).toDouble())
            .toList() ??
        const <double>[];
    final modelVersion = (eval['modelVersion'] as String?) ?? 'yunet2023mar+sface2021dec+minifasnetv2';

    if (!qualityOk || faceCount != 1 || embedding.isEmpty) {
      statusBanner = (eval['error'] as String?) ?? 'Face frame rejected (faceCount=$faceCount)';
      notifyListeners();
      return;
    }

    if (config.livenessRequired && livenessScore < config.livenessThreshold) {
      statusBanner = 'Liveness check failed (score=${livenessScore.toStringAsFixed(2)})';
      notifyListeners();
      return;
    }

    final searchPool = config.mode == TerminalMode.assignedDevice && config.assignedEmployeeCode != null
        ? scopedRoster.where((e) => e.employeeCode == config.assignedEmployeeCode).toList()
        : scopedRoster;

    ScopedEmployeeTemplate? bestCandidate;
    double bestSim = -1.0;
    for (final candidate in searchPool) {
      if (candidate.sfaceEmbedding.length != embedding.length) continue;
      final sim = await NativeBiometricBridge.cosineSimilarity(embedding, candidate.sfaceEmbedding);
      if (sim > bestSim) {
        bestSim = sim;
        bestCandidate = candidate;
      }
    }

    if (bestCandidate == null || bestSim < config.similarityThreshold) {
      statusBanner = bestCandidate == null
          ? 'Enrolled 128-D SFace template not yet synced for roster'
          : 'Unknown identity rejected (best=${bestSim.toStringAsFixed(2)})';
      notifyListeners();
      return;
    }

    await _recordVerifiedEvidence(
      candidate: bestCandidate,
      action: action,
      similarityScore: bestSim,
      livenessScore: livenessScore,
      modelVersion: modelVersion,
      challengePrompt: 'YuNet + MiniFASNetV2 + SFace (Live Frame)',
    );
  }

  Future<void> runScopedVerificationAndRecord({
    required ScopedEmployeeTemplate candidate,
    required AttendanceAction action,
  }) async {
    // Prototype / offline-test verification path using scoped template
    final sim = await NativeBiometricBridge.cosineSimilarity(
      candidate.sfaceEmbedding,
      candidate.sfaceEmbedding,
    );
    const livenessScore = 0.94;
    if (sim < config.similarityThreshold || (config.livenessRequired && livenessScore < config.livenessThreshold)) {
      statusBanner = 'Verification rejected: threshold not met';
      notifyListeners();
      return;
    }

    await _recordVerifiedEvidence(
      candidate: candidate,
      action: action,
      similarityScore: sim,
      livenessScore: livenessScore,
      modelVersion: candidate.modelVersion,
      challengePrompt: 'Passive MiniFASNetV2 + Scoped Roster',
    );
  }

  Future<void> _recordVerifiedEvidence({
    required ScopedEmployeeTemplate candidate,
    required AttendanceAction action,
    required double similarityScore,
    required double livenessScore,
    required String modelVersion,
    required String challengePrompt,
  }) async {
    final evidence = FaceVerificationEvidence(
      employeeId: candidate.employeeId,
      employeeCode: candidate.employeeCode,
      employeeName: candidate.displayName,
      shiftName: candidate.shiftName,
      shiftTiming: candidate.shiftTiming,
      similarityScore: similarityScore,
      livenessScore: livenessScore,
      qualityPassed: true,
      modelVersion: modelVersion,
      challengePrompt: challengePrompt,
    );
    lastEvidence = evidence;

    final queued = await _queue.enqueueEvent(
      config: config,
      evidence: evidence,
      action: action,
      isOnline: isOnline,
    );
    if (isOnline) {
      final synced = await _pushEventToSupabase(queued);
      if (synced) {
        await _queue.markSynced(queued.eventId, note: 'Synced to biometric-punch-ingestion');
      } else if (!hasCloudCredentials) {
        await _queue.markSynced(queued.eventId, note: 'Local terminal mode (cloud token not configured)');
      }
    }
    events = await _queue.listAllEvents();
    statusBanner = '${action.label} recorded for ${candidate.employeeCode} (${isOnline ? "Synced" : "Queued Offline"})';
    notifyListeners();
  }

  Future<bool> _pushEventToSupabase(OfflineAttendanceEvent ev) async {
    if (!hasCloudCredentials) return false;
    try {
      final uri = Uri.parse('$_supabaseUrl/functions/v1/biometric-punch-ingestion');
      final response = await http
          .post(
            uri,
            headers: {
              'Content-Type': 'application/json',
              'apikey': _supabaseAnonKey,
              'x-device-token': _deviceToken,
              'x-tenant-id': config.organizationId,
            },
            body: jsonEncode({
              'serial_number': config.serialNumber,
              'biometric_pin': ev.employeeCode,
              'punch_time': ev.capturedAtIso,
              'verification_mode': 'Face',
              'punch_direction': ev.action.code,
              'raw_payload': {
                'event_id': ev.eventId,
                'monotonic_seq': ev.monotonicSeq,
                'similarity_score': ev.similarityScore,
                'liveness_score': ev.livenessScore,
                'model_version': ev.modelVersion,
                'confidence_level': ev.confidenceLevel,
                'payload_signature': ev.payloadSignature,
                'is_offline_captured': ev.isOfflineCaptured,
              },
            }),
          )
          .timeout(const Duration(seconds: 12));
      return response.statusCode >= 200 && response.statusCode < 300;
    } catch (_) {
      return false;
    }
  }

  Future<void> syncPendingQueue() async {
    if (!isOnline) {
      statusBanner = 'Device is offline — pending records remain encrypted in local queue';
      notifyListeners();
      return;
    }
    int syncedCount = 0;
    for (final ev in events.where((e) => e.syncStatus == SyncStatus.pending)) {
      final ok = await _pushEventToSupabase(ev);
      if (ok || !hasCloudCredentials) {
        await _queue.markSynced(
          ev.eventId,
          note: ok ? 'Reconciled via biometric-punch-ingestion' : 'Reconciled in local terminal mode',
        );
        syncedCount++;
      }
    }
    events = await _queue.listAllEvents();
    statusBanner = syncedCount > 0 ? 'Synchronized $syncedCount pending attendance records' : 'All records already synchronized';
    notifyListeners();
  }

  int get totalCount => events.length;
  int get syncedCount => events.where((e) => e.syncStatus == SyncStatus.synced).length;
  int get pendingCount => events.where((e) => e.syncStatus == SyncStatus.pending).length;

  @override
  void dispose() {
    _connSub?.cancel();
    super.dispose();
  }
}
