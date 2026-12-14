import 'dart:async';

import 'package:flutter_test/flutter_test.dart';
import 'package:joy_facepoint/core/services/sync_loop.dart';

void main() {
  testWidgets('syncs at start and then every interval until stopped', (tester) async {
    var runs = 0;
    final loop = SyncLoop(() async => runs++, interval: const Duration(minutes: 15));
    loop.start();
    await tester.pump();
    expect(runs, 1);
    await tester.pump(const Duration(minutes: 31));
    expect(runs, 3);
    loop.stop();
    await tester.pump(const Duration(hours: 1));
    expect(runs, 3);
  });

  test('a second request while syncing joins the first', () async {
    var runs = 0;
    final gate = Completer<void>();
    final loop = SyncLoop(() {
      runs++;
      return gate.future;
    });
    final a = loop.run();
    final b = loop.run();
    gate.complete();
    await Future.wait([a, b]);
    expect(runs, 1);
    await loop.run();
    expect(runs, 2);
  });

  test('serial tasks never overlap, even after one fails', () async {
    final serial = Serial();
    final log = <String>[];
    Future<void> task(String name, {bool fail = false}) async {
      log.add('$name in');
      await Future<void>.delayed(const Duration(milliseconds: 5));
      log.add('$name out');
      if (fail) throw StateError(name);
    }

    final a = serial.run(() => task('a', fail: true));
    final b = serial.run(() => task('b'));
    await expectLater(a, throwsStateError);
    await b;
    expect(log, ['a in', 'a out', 'b in', 'b out']);
  });
}
