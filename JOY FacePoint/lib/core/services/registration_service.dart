import '../models/terminal_models.dart';
import 'roster_service.dart';

/// What the server confirmed about this terminal.
typedef Registration = ({String organizationName, String workLocationName, String serialNumber, bool assigned});

enum RegistrationFailure {
  rejected('Registration key rejected',
      'It may be mistyped, expired or revoked. Check it, or ask your administrator for a new one.'),
  offline('No connection to the server', 'Check Wi-Fi or mobile data, then try again.'),
  server('The server could not answer', 'Wait a moment and try again. If it continues, tell your administrator.'),
  unavailable('Registration is not available on the server', 'Ask your administrator to set up FacePoint.'),
  notConfigured('This app build has no server address', 'Ask your administrator for a configured build.'),
  wrongMode('This key is for the other device mode', 'Go back and choose the mode this key was issued for.'),
  storage('The key could not be saved on this device', 'Restart the app and try again.');

  final String title;
  final String help;
  const RegistrationFailure(this.title, this.help);
}

/// Carries no server text and no key, so it is safe to show or log.
class RegistrationError implements Exception {
  final RegistrationFailure kind;
  const RegistrationError(this.kind);

  String get title => kind.title;
  String get help => kind.help;

  @override
  String toString() => 'RegistrationError(${kind.name})';
}

/// Asks the server about [key] and [store]s it only when accepted for [mode].
/// [fetch] is null when the build has no server configured.
Future<Registration> registerTerminal(
  String key,
  DeviceMode mode, {
  required Future<Map<String, dynamic>> Function(String key)? fetch,
  required Future<void> Function(String key) store,
}) async {
  if (fetch == null) throw const RegistrationError(RegistrationFailure.notConfigured);
  final trimmed = key.trim();
  final Registration result;
  try {
    final json = await fetch(trimmed);
    result = (
      organizationName: json['organizationName'] as String,
      workLocationName: json['workLocationName'] as String,
      serialNumber: json['serialNumber'] as String,
      // The server, not this device, says whether an employee is assigned.
      assigned: json['assignedEmployeeId'] != null,
    );
  } on RosterException catch (e) {
    throw RegistrationError(switch (e.status) {
      401 => RegistrationFailure.rejected,
      0 => RegistrationFailure.offline,
      404 => RegistrationFailure.unavailable,
      _ => RegistrationFailure.server,
    });
  } catch (_) {
    throw const RegistrationError(RegistrationFailure.server);
  }
  if (result.assigned != (mode == DeviceMode.assignedDevice)) {
    throw const RegistrationError(RegistrationFailure.wrongMode);
  }
  try {
    await store(trimmed);
  } catch (_) {
    throw const RegistrationError(RegistrationFailure.storage);
  }
  return result;
}
