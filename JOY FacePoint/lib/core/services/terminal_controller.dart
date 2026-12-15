import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'package:connectivity_plus/connectivity_plus.dart';
import 'package:flutter/foundation.dart';
import 'package:http/http.dart' as http;
import 'package:path/path.dart' as p;
import 'package:shared_preferences/shared_preferences.dart';
import 'package:sqflite/sqflite.dart';
import '../models/terminal_models.dart';
import 'enrollment_service.dart';
import 'face_matcher.dart';
import 'identity_check.dart';
import 'liveness_check.dart';
import 'native_biometric_bridge.dart';
import 'offline_queue_service.dart';
import 'punch_payload.dart';
import 'registration_service.dart';
import 'roster_service.dart';
import 'setup_service.dart';
import 'sync_loop.dart';
import 'token_store.dart';

typedef _Sent = ({String note, PunchConfirmation? confirmation});

class TerminalController extends ChangeNotifier {
  static const String _supabaseUrl = String.fromEnvironment('SUPABASE_URL');
  static const String _supabaseAnonKey = String.fromEnvironment('SUPABASE_ANON_KEY');
  static const _seenKey = 'facepoint_last_seen';

  String _deviceToken = '';

  /// False until the stored terminal key has been looked for.
  bool loaded = false;

  /// Startup did not finish, so the registration could not be checked.
  bool startFailed = false;
  bool get keyRejected => _rosterService?.rejected == true;
  bool get hasKey => _deviceToken.isNotEmpty;
  DateTime? _lastSeen;
  TokenStore? _tokens;
  late final SyncLoop _loop = SyncLoop(_syncNow);
  final Serial _sends = Serial();

  /// The server rejected the terminal key, or none was entered.
  bool get needsKey => _deviceToken.isEmpty || _rosterService?.rejected == true;

  final OfflineQueueService _queue = OfflineQueueService();
  StreamSubscription<List<ConnectivityResult>>? _connSub;

  TerminalConfig config = const TerminalConfig();
  RosterService? _rosterService;
  Roster? roster;

  List<ScopedEmployeeTemplate> get scopedRoster => roster?.employees ?? const [];

  bool isOnline = true;

  /// Whether the last refresh reached the server; null before one was tried.
  bool? serverReachable;
  bool isKioskLocked = false;
  Map<String, dynamic> engineInfo = {};
  Map<String, dynamic> deviceIntegrity = {};
  List<OfflineAttendanceEvent> events = [];
  FaceVerificationEvidence? lastEvidence;
  String? statusBanner;

  Future<void> initialize() async {
    try {
      // A platform call that never answers must not strand the welcome screen.
      await _start().timeout(const Duration(seconds: 10), onTimeout: () {
        startFailed = true;
      });
    } catch (_) {
      startFailed = true;
      rethrow;
    } finally {
      // Even a failed start must leave the welcome screen usable.
      loaded = true;
      notifyListeners();
    }
  }

  Future<void> _start() async {
    engineInfo = await NativeBiometricBridge.getEngineInfo();
    deviceIntegrity = await NativeBiometricBridge.checkDeviceIntegrity();
    isKioskLocked = await NativeBiometricBridge.isInLockTaskMode();
    events = await _queue.listAllEvents();
    final conn = await Connectivity().checkConnectivity();
    isOnline = !conn.contains(ConnectivityResult.none);
    _connSub = Connectivity().onConnectivityChanged.listen((results) async {
      final wasOnline = isOnline;
      isOnline = !results.contains(ConnectivityResult.none);
      notifyListeners();
      if (isOnline && !wasOnline) await _loop.run();
    });
    notifyListeners();
    final prefs = await SharedPreferences.getInstance();
    _lastSeen = DateTime.tryParse(prefs.getString(_seenKey) ?? '');
    _tokens = TokenStore(
      File(p.join(await getDatabasesPath(), 'facepoint_token.bin')),
      seal: NativeBiometricBridge.seal,
      open: NativeBiometricBridge.open,
    );
    _deviceToken = await _tokens!.read();
    await _openRoster();
    _loop.start();
  }

  Future<void> _openRoster() async {
    if (!hasCloudCredentials) {
      _rosterService = null;
      statusBanner = 'Terminal is not credentialed';
      _apply(null);
      return;
    }
    final service = _rosterService = RosterService(
      http.Client(),
      seal: NativeBiometricBridge.seal,
      open: NativeBiometricBridge.open,
      cache: File(p.join(await getDatabasesPath(), 'facepoint_roster.bin')),
      url: _supabaseUrl,
      anonKey: _supabaseAnonKey,
      deviceToken: _deviceToken,
    );
    _apply(await service.load());
  }

  Future<void> setDeviceKey(String key) async {
    await _tokens?.write(key);
    _deviceToken = await _tokens?.read() ?? '';
    await _openRoster();
    await _loop.run();
  }

  /// Null when the build has no server configured.
  Fetch? get _check => _send('roster');

  Fetch? _send(String action, [Map<String, dynamic> more = const {}]) => _supabaseUrl.isEmpty || _supabaseAnonKey.isEmpty
      ? null
      : (key) async {
          final client = http.Client();
          try {
            // Only `call` is used, so a refused key leaves the cached roster alone.
            return await RosterService(
              client,
              seal: NativeBiometricBridge.seal,
              open: NativeBiometricBridge.open,
              cache: File(p.join(await getDatabasesPath(), 'facepoint_roster.bin')),
              url: _supabaseUrl,
              anonKey: _supabaseAnonKey,
              deviceToken: key,
            ).call({'action': action, ...more});
          } finally {
            client.close();
          }
        };

  /// Checks the key with the server before it replaces anything on this device.
  Future<Registration> register(String key, DeviceMode mode) => registerTerminal(
        key,
        mode,
        fetch: _check,
        store: (accepted) async {
          await setDeviceKey(accepted);
          if (_deviceToken != accepted) throw StateError('Terminal key was not saved');
        },
      );

  /// The server's current answer about this terminal, or its cached one when offline.
  Future<Confirmed> currentRegistration() =>
      registrationStatus(_deviceToken, fetch: _check, cached: _cached, now: DateTime.now().toUtc());

  Future<FactoryAssignment> currentFactory() => factoryAssignment(
        _deviceToken,
        fetch: _check,
        cached: _cached,
        cachedLocation: roster?.workLocation,
        now: DateTime.now().toUtc(),
      );

  /// The staff list as the server has it now.
  Future<Staff> currentStaff() async => staffFrom(
      Roster.fromJson(await askServer(_deviceToken, fetch: _send('roster')), DateTime.now().toUtc()));

  Staff? get cachedStaff => switch (roster) { final r? => staffFrom(r), null => null };

  /// What the server says about this employee now. Throws [RosterException] with the server's reason.
  Future<Eligibility> checkEligibility(String employeeId, String adminPin) async {
    final send = _send('eligibility', {'employeeId': employeeId, 'adminPin': adminPin});
    if (send == null) throw const RosterException(0, 'No server is configured');
    return eligibilityFrom(await send(_deviceToken));
  }

  /// Has the server check the admin PIN. Throws [RosterException] unless it accepts it.
  Future<void> unlockAdmin(String adminPin) async {
    final send = _send('unlock', {'adminPin': adminPin});
    if (send == null) throw const RosterException(0, 'No server is configured');
    if ((await send(_deviceToken))['ok'] != true) throw const RosterException(502, 'Not confirmed');
  }

  SyncState get syncSummary =>
      syncState(events, online: isOnline, rosterAt: roster?.fetchedAt, offlineProblem: rosterProblem);

  /// Sends what is queued and says what happened.
  Future<String> syncNow() async {
    await _loop.run();
    return statusBanner ?? '';
  }

  Future<SetupData> currentSetup() async => (
        factory: await currentFactory(),
        setup: await attendanceSetup(_deviceToken, fetch: _send('setup')),
      );

  Confirmed? get _cached {
    final cached = roster;
    return cached == null
          ? null
          : (
              registration: (
                terminalId: cached.terminalId,
                organizationName: cached.organizationName,
                workLocationName: cached.workLocationName,
                serialNumber: cached.serialNumber,
                assigned: cached.assignedEmployeeId != null,
              ),
              at: cached.fetchedAt,
              offline: true,
            );
  }

  void _seen(DateTime now) {
    if (_lastSeen != null && !now.isAfter(_lastSeen!)) return;
    _lastSeen = now;
    SharedPreferences.getInstance().then((prefs) => prefs.setString(_seenKey, now.toIso8601String()));
  }

  Future<void> refreshRoster() async {
    final service = _rosterService;
    if (service == null) return;
    final fresh = await service.refresh();
    serverReachable = fresh != null;
    // A fresh roster was fetched with a working server, so trust the clock as it is now.
    if (fresh != null) {
      _lastSeen = null;
      _seen(fresh.fetchedAt);
    }
    // On failure fall back to the cache; a rejected token has already deleted it.
    _apply(fresh ?? await service.load());
    if (fresh == null) {
      statusBanner = service.lastError;
      notifyListeners();
    }
  }

  /// Enroll or revoke, then resync. Throws [RosterException] with the server's reason.
  Future<Map<String, dynamic>> callRoster(Map<String, dynamic> body) async {
    final service = _rosterService;
    if (service == null) throw const RosterException(0, 'Terminal is not credentialed');
    final answer = await service.call(body);
    // The server has already acted: a failed resync must not read as a failed call.
    try {
      await refreshRoster();
    } catch (_) {}
    return answer;
  }

  void _apply(Roster? next) {
    roster = next;
    config = next == null
        ? const TerminalConfig()
        : TerminalConfig(
            organizationId: next.organizationId,
            organizationName: next.organizationName,
            terminalId: next.terminalId,
            serialNumber: next.serialNumber,
            workLocationName: next.workLocationName,
            mode: next.assignedEmployeeId == null ? TerminalMode.factoryKiosk : TerminalMode.assignedDevice,
          );
    notifyListeners();
  }

  /// Why no one can be matched right now, or null.
  String? get rosterProblem {
    if (!hasCloudCredentials) return 'Terminal is not credentialed';
    final current = roster;
    if (current == null) return 'No roster yet: connect to the internet and sync';
    final now = DateTime.now().toUtc();
    final expired = rosterExpired(current.fetchedAt, now, _lastSeen);
    _seen(now);
    if (expired) {
      return 'Roster is older than 7 days: connect and sync';
    }
    return null;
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

  LivenessEvidence? _liveness;

  /// Keeps a passed liveness check for the identity step. It never travels in a route argument.
  void holdLiveness(LivenessEvidence evidence) => _liveness = evidence;

  ({ScopedEmployeeTemplate employee, double score, LivenessEvidence live})? _identified;

  /// Forgets the face and the match of an abandoned scan.
  void discardVerification() {
    _liveness = null;
    _identified = null;
  }

  /// Matches the held live face. Records nothing.
  Identification identifyHeld() {
    final live = _liveness;
    _liveness = null;
    final found = identify(live, rosterProblem, scopedRoster, DateTime.now());
    final employee = found.employee;
    _identified = employee == null ? null : (employee: employee, score: found.score, live: live!);
    return found;
  }

  /// Who was just matched, or null. Reading it records nothing.
  VerifiedPerson? verifiedPerson(DateTime now) {
    final held = _identified;
    if (held == null || !isFresh(held.live, now)) return null;
    final e = held.employee;
    final last = lastToday(events, e.employeeId, now);
    final time = last == null ? null : DateTime.parse(last.capturedAtIso).toLocal();
    return (
      name: e.displayName,
      code: e.employeeCode,
      shift: '${e.shiftName} ${e.shiftTiming}'.trim(),
      earlier: last == null
          ? null
          : '${last.action.label} at ${time!.hour.toString().padLeft(2, '0')}:${time.minute.toString().padLeft(2, '0')}',
      remaining: evidenceLife - now.difference(held.live.at),
    );
  }

  /// Records the punch for the person just identified. The match is used up either way.
  Future<ScanResult> recordIdentified(AttendanceAction action) async {
    ScanResult refused(String reason) => ScanResult.refused(action, reason, DateTime.now());

    final held = _identified;
    _identified = null;
    if (held == null || !isFresh(held.live, DateTime.now())) {
      return refused('The verification has expired. Please scan again.');
    }
    final problem = rosterProblem;
    if (problem != null) return refused(problem);

    return _recordVerifiedEvidence(
      candidate: held.employee,
      action: action,
      similarityScore: held.score,
      livenessScore: held.live.score,
      modelVersion: held.live.modelVersion,
      challengePrompt: 'YuNet + MiniFASNetV2 + SFace (on device)',
    );
  }

  Future<ScanResult> _recordVerifiedEvidence({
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
      punchPin: candidate.punchPin,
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
    var note = 'Offline: will sync when the network is back';
    PunchConfirmation? confirmation;
    if (isOnline) (note: note, confirmation: confirmation) = await _sendAndStore(queued);
    events = await _queue.listAllEvents();
    notifyListeners();
    return ScanResult(
      action: action,
      status: events.firstWhere((e) => e.eventId == queued.eventId).syncStatus,
      message: note,
      at: DateTime.parse(queued.capturedAtIso).toLocal(),
      name: candidate.displayName,
      code: candidate.employeeCode,
      shift: candidate.shiftTiming.isEmpty ? candidate.shiftName : '${candidate.shiftName} ${candidate.shiftTiming}',
      confirmation: confirmation,
    );
  }

  // One send at a time, and never for a row another pass has already settled.
  Future<_Sent> _sendAndStore(OfflineAttendanceEvent ev) => _sends.run(() async {
        if (!await _queue.isPending(ev.eventId)) return (note: 'Already sent', confirmation: null);
        final result = await _pushEventToSupabase(ev);
        await _queue.setResult(ev.eventId, result.status, result.note);
        return (note: result.note, confirmation: result.confirmation);
      });

  Future<({SyncStatus status, String note, PunchConfirmation? confirmation})> _pushEventToSupabase(
      OfflineAttendanceEvent ev) async {
    ({SyncStatus status, String note, PunchConfirmation? confirmation}) pending(String note) =>
        (status: SyncStatus.pending, note: note, confirmation: null);
    final direction = punchDirection(ev.action);
    if (direction == null) return pending('Server does not support breaks');
    if (!hasCloudCredentials) return pending('Cloud credentials not configured');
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
      final body = decoded is Map<String, dynamic> ? decoded : const <String, dynamic>{};
      final outcome = syncOutcome(response.statusCode, body, ev.employeeId, direction: direction);
      return (
        status: outcome.status,
        note: outcome.note,
        confirmation: outcome.status == SyncStatus.synced ? punchConfirmation(body) : null,
      );
    } catch (_) {
      return pending('Could not reach the server');
    }
  }

  Future<void> syncPendingQueue() => _loop.run();

  Future<void> _syncNow() async {
    if (!isOnline) {
      statusBanner = 'Device is offline: pending records stay in the local queue';
      notifyListeners();
      return;
    }
    await refreshRoster();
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
    _loop.stop();
    super.dispose();
  }
}
