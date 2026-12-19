import 'dart:io';
import 'dart:typed_data';

import 'package:flutter_test/flutter_test.dart';
import 'package:joy_facepoint/core/services/token_store.dart';

Uint8List flip(Uint8List b) => Uint8List.fromList([for (final x in b) x ^ 0x5a]);

void main() {
  test('the terminal key is kept sealed and read back', () async {
    final dir = Directory.systemTemp.createTempSync('token');
    addTearDown(() => dir.deleteSync(recursive: true));
    final file = File('${dir.path}/token.bin');
    final store = TokenStore(file, seal: (b) async => flip(b), open: (b) async => flip(b));

    expect(await store.read(), '');
    await store.write('  secret-key  ');
    expect(await store.read(), 'secret-key');
    expect(String.fromCharCodes(file.readAsBytesSync()), isNot(contains('secret')));
    await store.write('');
    expect(file.existsSync(), isFalse);
  });
}
