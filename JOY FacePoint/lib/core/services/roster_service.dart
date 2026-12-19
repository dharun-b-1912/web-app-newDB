import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:http/http.dart' as http;

import '../models/terminal_models.dart';

typedef Cipher = Future<Uint8List> Function(Uint8List bytes);
typedef Assignable = ({
  String employeeId,
  String employeeCode,
  String displayName,
  DateTime? enrolledAt,
  bool consentWithdrawn,
});

class RosterException implements Exception {
  final int status;
  final String message;
  const RosterException(this.status, this.message);

  @override
  String toString() => message;
}

class Roster {
  final String organizationId;
  final String organizationName;
  final String terminalId;
  final String serialNumber;
  final String workLocationName;
  final String? assignedEmployeeId;
  final Object? workLocation;
  final DateTime fetchedAt;
  final List<ScopedEmployeeTemplate> employees;
  final List<Assignable> assignable;

  Roster.fromJson(Map<String, dynamic> j, this.fetchedAt)
      : organizationId = j['organizationId'] as String,
        organizationName = j['organizationName'] as String,
        terminalId = j['terminalId'] as String,
        serialNumber = j['serialNumber'] as String,
        workLocationName = j['workLocationName'] as String,
        assignedEmployeeId = j['assignedEmployeeId'] as String?,
        workLocation = j['workLocation'],
        employees = [
          for (final e in j['employees'] as List) ScopedEmployeeTemplate.fromJson(e as Map<String, dynamic>),
        ],
        assignable = [
          for (final e in j['assignable'] as List)
            (
              employeeId: e['employeeId'] as String,
              employeeCode: e['employeeCode'] as String,
              displayName: e['displayName'] as String,
              enrolledAt: DateTime.tryParse(e['enrolledAt'] as String? ?? ''),
              consentWithdrawn: e['consentWithdrawn'] == true,
            ),
        ];
}

/// The `facepoint-roster` client plus its sealed on-device cache.
class RosterService {
  final http.Client client;
  final Cipher seal;
  final Cipher open;
  final File cache;
  final String url;
  final String anonKey;
  final String deviceToken;
  String? lastError;
  bool rejected = false;

  RosterService(
    this.client, {
    required this.seal,
    required this.open,
    required this.cache,
    required this.url,
    required this.anonKey,
    required this.deviceToken,
  });

  Future<Map<String, dynamic>> call(Map<String, dynamic> body) async {
    final http.Response response;
    try {
      response = await client
          .post(
            Uri.parse('$url/functions/v1/facepoint-roster'),
            headers: {'Content-Type': 'application/json', 'apikey': anonKey, 'x-device-token': deviceToken},
            body: jsonEncode(body),
          )
          .timeout(const Duration(seconds: 20));
    } catch (_) {
      throw const RosterException(0, 'Could not reach the server');
    }
    Map<String, dynamic> decoded;
    try {
      decoded = jsonDecode(response.body) as Map<String, dynamic>;
    } catch (_) {
      decoded = const {};
    }
    if (response.statusCode != 200) {
      throw RosterException(response.statusCode, decoded['error']?.toString() ?? 'HTTP ${response.statusCode}');
    }
    return decoded;
  }

  /// Null on failure, with [lastError] set. A rejected terminal also loses its cached templates.
  Future<Roster?> refresh() async {
    lastError = null;
    try {
      final json = await call({'action': 'roster'});
      final now = DateTime.now().toUtc();
      final roster = Roster.fromJson(json, now);
      final plain = utf8.encode(jsonEncode({'fetchedAt': now.toIso8601String(), 'roster': json}));
      await cache.writeAsBytes(await seal(plain), flush: true);
      rejected = false;
      return roster;
    } on RosterException catch (e) {
      lastError = e.message;
      if (e.status == 401) {
        rejected = true;
        await _drop();
      }
    } catch (_) {
      lastError = 'The roster could not be saved';
    }
    return null;
  }

  Future<Roster?> load() async {
    if (!await cache.exists()) return null;
    try {
      final saved = jsonDecode(utf8.decode(await open(await cache.readAsBytes()))) as Map<String, dynamic>;
      return Roster.fromJson(saved['roster'] as Map<String, dynamic>, DateTime.parse(saved['fetchedAt'] as String));
    } catch (_) {
      await _drop();
      return null;
    }
  }

  Future<void> _drop() async {
    if (await cache.exists()) await cache.delete();
  }
}
