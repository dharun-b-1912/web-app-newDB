import 'dart:convert';
import 'package:crypto/crypto.dart';
import 'package:path/path.dart' as p;
import 'package:shared_preferences/shared_preferences.dart';
import 'package:sqflite/sqflite.dart';
import 'package:uuid/uuid.dart';
import '../models/terminal_models.dart';

class OfflineQueueService {
  static const _dbName = 'joy_facepoint_queue.db';
  static const _table = 'offline_attendance_events';
  static const _seqKey = 'facepoint_monotonic_seq';
  static const _uuid = Uuid();

  Database? _db;

  Future<Database> _getDb() async {
    if (_db != null) return _db!;
    final dbPath = p.join(await getDatabasesPath(), _dbName);
    _db = await openDatabase(
      dbPath,
      version: 2,
      onUpgrade: (db, _, _) async {
        await db.execute("ALTER TABLE $_table ADD COLUMN punch_pin TEXT NOT NULL DEFAULT ''");
        // Version 1 rows could be made without a face; they must never be sent.
        await db.update(_table, {'sync_status': SyncStatus.flagged.code, 'sync_note': 'prototype record, never sent'});
      },
      onCreate: (db, _) async {
        await db.execute('''
          CREATE TABLE $_table (
            event_id TEXT PRIMARY KEY,
            monotonic_seq INTEGER NOT NULL,
            organization_id TEXT NOT NULL,
            terminal_id TEXT NOT NULL,
            employee_id TEXT NOT NULL,
            employee_code TEXT NOT NULL,
            employee_name TEXT NOT NULL,
            punch_pin TEXT NOT NULL,
            action TEXT NOT NULL,
            captured_at TEXT NOT NULL,
            similarity_score REAL NOT NULL,
            liveness_score REAL NOT NULL,
            model_version TEXT NOT NULL,
            is_offline_captured INTEGER NOT NULL,
            confidence_level TEXT NOT NULL,
            payload_signature TEXT NOT NULL,
            sync_status TEXT NOT NULL,
            sync_note TEXT
          )
        ''');
      },
    );
    return _db!;
  }

  Future<int> _nextMonotonicSeq() async {
    final prefs = await SharedPreferences.getInstance();
    final next = (prefs.getInt(_seqKey) ?? 0) + 1;
    await prefs.setInt(_seqKey, next);
    return next;
  }

  String _signEvent({
    required String eventId,
    required int seq,
    required String orgId,
    required String empId,
    required String action,
    required String capturedAt,
  }) {
    final raw = '$eventId|$seq|$orgId|$empId|$action|$capturedAt';
    return sha256.convert(utf8.encode(raw)).toString();
  }

  Future<OfflineAttendanceEvent> enqueueEvent({
    required TerminalConfig config,
    required FaceVerificationEvidence evidence,
    required AttendanceAction action,
    required bool isOnline,
  }) async {
    final db = await _getDb();
    final eventId = _uuid.v4();
    final seq = await _nextMonotonicSeq();
    final capturedAt = DateTime.now().toUtc().toIso8601String();
    final sig = _signEvent(
      eventId: eventId,
      seq: seq,
      orgId: config.organizationId,
      empId: evidence.employeeId,
      action: action.code,
      capturedAt: capturedAt,
    );

    final event = OfflineAttendanceEvent(
      eventId: eventId,
      monotonicSeq: seq,
      organizationId: config.organizationId,
      terminalId: config.terminalId,
      employeeId: evidence.employeeId,
      employeeCode: evidence.employeeCode,
      employeeName: evidence.employeeName,
      punchPin: evidence.punchPin,
      action: action,
      capturedAtIso: capturedAt,
      similarityScore: evidence.similarityScore,
      livenessScore: evidence.livenessScore,
      modelVersion: evidence.modelVersion,
      isOfflineCaptured: !isOnline,
      confidenceLevel: isOnline ? 'SERVER_VERIFIED_READY' : 'PROVISIONAL_OFFLINE',
      payloadSignature: sig,
      syncStatus: SyncStatus.pending,
      syncNote: isOnline ? 'Queued for immediate upload' : 'Captured offline (awaiting connectivity)',
    );

    await db.insert(_table, event.toDbMap(), conflictAlgorithm: ConflictAlgorithm.ignore);
    return event;
  }

  Future<List<OfflineAttendanceEvent>> listAllEvents() async {
    final db = await _getDb();
    final rows = await db.query(_table, orderBy: 'monotonic_seq DESC');
    return rows.map(OfflineAttendanceEvent.fromDbMap).toList();
  }

  Future<bool> isPending(String eventId) async {
    final db = await _getDb();
    final rows = await db.query(
      _table,
      where: 'event_id = ? AND sync_status = ?',
      whereArgs: [eventId, SyncStatus.pending.code],
    );
    return rows.isNotEmpty;
  }

  Future<void> setResult(String eventId, SyncStatus status, String note) async {
    final db = await _getDb();
    await db.update(
      _table,
      {'sync_status': status.code, 'sync_note': note},
      where: 'event_id = ?',
      whereArgs: [eventId],
    );
  }
}
