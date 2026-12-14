import 'dart:async';
import 'dart:convert';
import 'package:connectivity_plus/connectivity_plus.dart';
import 'package:flutter/foundation.dart';
import 'package:http/http.dart' as http;
import '../models/terminal_models.dart';
import 'native_biometric_bridge.dart';
import 'offline_queue_service.dart';
import 'punch_payload.dart';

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

  // Filled by roster sync; nothing can match until it is.
  List<ScopedEmployeeTemplate> scopedRoster = const [];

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
      assignedEmployeeCode: mode == TerminalMode.assignedDevice ? scopedRoster.firstOrNull?.employeeCode : null,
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
      punchPin: candidate.employeeCode,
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
    var note = 'Queued offline';
    if (isOnline) note = await _sendAndStore(queued);
    events = await _queue.listAllEvents();
    statusBanner = '${action.label} for ${candidate.employeeCode}: $note';
    notifyListeners();
  }

  Future<String> _sendAndStore(OfflineAttendanceEvent ev) async {
    final result = await _pushEventToSupabase(ev);
    await _queue.setResult(ev.eventId, result.status, result.note);
    return result.note;
  }

  Future<({SyncStatus status, String note})> _pushEventToSupabase(OfflineAttendanceEvent ev) async {
    final direction = punchDirection(ev.action);
    if (direction == null) return (status: SyncStatus.pending, note: 'Server does not support breaks');
    if (!hasCloudCredentials) return (status: SyncStatus.pending, note: 'Cloud credentials not configured');
    try {
      final response = await http
          .post(
            Uri.parse('$_supabaseUrl/functions/v1/biometric-punch-ingestion'),
            headers: {
              'Content-Type': 'application/json',
              'apikey': _supabaseAnonKey,
              'x-device-token': _deviceToken,
              'x-tenant-id': config.organizationId,
            },
            body: jsonEncode({
              'serial_number': config.serialNumber,
              'biometric_pin': ev.punchPin,
              'punch_time': ev.capturedAtIso,
              'verification_mode': 'Face',
              'punch_direction': direction,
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
      final decoded = jsonDecode(response.body);
      return syncOutcome(response.statusCode, decoded is Map<String, dynamic> ? decoded : const {});
    } catch (_) {
      return (status: SyncStatus.pending, note: 'Could not reach the server');
    }
  }

  Future<void> syncPendingQueue() async {
    if (!isOnline) {
      statusBanner = 'Device is offline: pending records stay in the local queue';
      notifyListeners();
      return;
    }
    for (final ev in events.where((e) => e.syncStatus == SyncStatus.pending).toList().reversed) {
      await _sendAndStore(ev);
    }
    events = await _queue.listAllEvents();
    statusBanner = pendingCount == 0 ? 'No pending records' : '$pendingCount records still pending';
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
