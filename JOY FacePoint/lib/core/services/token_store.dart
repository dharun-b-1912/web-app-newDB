import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

/// The terminal key, entered on the device and kept sealed. It is never built into the APK.
class TokenStore {
  final File file;
  final Future<Uint8List> Function(Uint8List) seal;
  final Future<Uint8List> Function(Uint8List) open;

  const TokenStore(this.file, {required this.seal, required this.open});

  Future<String> read() async {
    try {
      if (!await file.exists()) return '';
      return utf8.decode(await open(await file.readAsBytes()));
    } catch (_) {
      return '';
    }
  }

  Future<void> write(String token) async {
    final value = token.trim();
    if (value.isEmpty) {
      if (await file.exists()) await file.delete();
      return;
    }
    await file.writeAsBytes(await seal(utf8.encode(value)), flush: true);
  }
}
