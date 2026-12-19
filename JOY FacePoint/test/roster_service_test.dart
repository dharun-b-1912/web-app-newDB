import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:joy_facepoint/core/services/roster_service.dart';

Uint8List flip(Uint8List b) => Uint8List.fromList([for (final x in b) x ^ 0x5a]);

String reply(List<String> ids) => jsonEncode({
      'organizationId': 'org1',
      'organizationName': 'Org',
      'terminalId': 't1',
      'serialNumber': 'FP-1',
      'workLocationName': 'Gate',
      'assignedEmployeeId': null,
      'employees': [
        for (final id in ids)
          {
            'employeeId': id, 'employeeCode': id, 'displayName': id, 'punchPin': id,
            'shiftName': 'Not rostered', 'shiftTiming': '', 'modelVersion': 'm1',
            'embeddings': [[1, 0]],
          },
      ],
      'assignable': [{'employeeId': 'e1', 'employeeCode': 'E1', 'displayName': 'One'}],
    });

void main() {
  late Directory dir;
  late File cache;
  var status = 200;
  var body = reply(['e1', 'e2']);
  var openFails = false;

  RosterService service() => RosterService(
        MockClient((_) async => http.Response(body, status)),
        seal: (b) async => flip(b),
        open: (b) async => openFails ? throw Exception('key lost') : flip(b),
        cache: cache,
        url: 'https://example.test',
        anonKey: 'anon',
        deviceToken: 'token',
      );

  setUp(() {
    dir = Directory.systemTemp.createTempSync('roster');
    cache = File('${dir.path}/roster.bin');
    status = 200;
    body = reply(['e1', 'e2']);
    openFails = false;
  });
  tearDown(() => dir.deleteSync(recursive: true));

  test('a refresh is cached sealed and replaces the previous list', () async {
    await service().refresh();
    body = reply(['e2']);
    await service().refresh();
    final roster = await service().load();
    expect(roster!.employees.map((e) => e.employeeId), ['e2']);
    expect(roster.assignable.single.displayName, 'One');
    expect(utf8.decode(cache.readAsBytesSync(), allowMalformed: true), isNot(contains('employeeId')));
  });

  test('a server error keeps the cache', () async {
    await service().refresh();
    status = 500;
    body = '{"error":"down"}';
    final s = service();
    expect(await s.refresh(), isNull);
    expect(s.lastError, 'down');
    expect(await s.load(), isNotNull);
  });

  test('a rejected token deletes the cached templates', () async {
    await service().refresh();
    status = 401;
    body = '{"error":"Terminal token rejected"}';
    await service().refresh();
    expect(cache.existsSync(), isFalse);
  });

  test('a cache that cannot be decrypted is dropped', () async {
    await service().refresh();
    openFails = true;
    expect(await service().load(), isNull);
    expect(cache.existsSync(), isFalse);
  });
}
