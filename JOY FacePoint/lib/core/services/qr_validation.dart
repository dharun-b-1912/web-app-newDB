import '../models/terminal_models.dart';

enum QrVerdict { valid, invalid, expired, used, offline, pending }

/// The server's answer about a scanned code. Never holds the code itself.
class QrResult {
  final QrVerdict verdict;
  final String? organization;
  final DateTime? expiresAt;
  const QrResult(this.verdict, {this.organization, this.expiresAt});
}

/// Only a server may decide a code is valid.
typedef QrValidator = Future<QrResult> Function(String payload, DeviceMode mode);

/// shortcut: the server issues no registration codes, so nothing is ever accepted.
/// Replace with the real call once it has a one-time code contract.
Future<QrResult> pendingValidator(String payload, DeviceMode mode) async => const QrResult(QrVerdict.pending);
