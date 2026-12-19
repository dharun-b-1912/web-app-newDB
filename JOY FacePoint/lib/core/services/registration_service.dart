import '../models/terminal_models.dart';
import 'roster_service.dart';

/// What the server confirmed about this terminal.
typedef Registration = ({String terminalId, String organizationName, String workLocationName, String serialNumber, bool assigned});

enum RegistrationFailure {
  rejected('Registration key rejected',
      'It may be mistyped, expired or revoked. Check it, or ask your administrator for a new one.'),
  offline('No connection to the server', 'Check Wi-Fi or mobile data, then try again.'),
  server('The server could not answer', 'Wait a moment and try again. If it continues, tell your administrator.'),
  unavailable('Registration is not available on the server', 'Ask your administrator to set up FacePoint.'),
  notConfigured('This app build has no server address', 'Ask your administrator for a configured build.'),
  notRegistered('This device is not registered', 'Start device setup to register it.'),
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

typedef Fetch = Future<Map<String, dynamic>> Function(String key);

/// A registration and when the server said so; [offline] when it could not be re-checked.
typedef Confirmed = ({Registration registration, DateTime at, bool offline});

Future<Registration> _ask(Fetch? fetch, String key) async {
  if (fetch == null) throw const RegistrationError(RegistrationFailure.notConfigured);
  try {
    final json = await fetch(key);
    return (
      terminalId: json['terminalId'] as String,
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
}

/// Asks the server about [key] and [store]s it only when accepted for [mode].
/// [fetch] is null when the build has no server configured.
Future<Registration> registerTerminal(
  String key,
  DeviceMode mode, {
  required Fetch? fetch,
  required Future<void> Function(String key) store,
}) async {
  final trimmed = key.trim();
  final result = await _ask(fetch, trimmed);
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

/// Reads an existing registration with the stored [key]. Registers nothing.
/// [cached] is the server's earlier answer, shown only when it cannot be reached.
Future<Confirmed> registrationStatus(
  String key, {
  required Fetch? fetch,
  required Confirmed? cached,
  required DateTime now,
}) async {
  if (key.isEmpty) throw const RegistrationError(RegistrationFailure.notRegistered);
  try {
    return (registration: await _ask(fetch, key), at: now, offline: false);
  } on RegistrationError catch (e) {
    if (e.kind != RegistrationFailure.offline || cached == null) rethrow;
    return (registration: cached.registration, at: cached.at, offline: true);
  }
}

/// Details of the work location a terminal was provisioned for. Null: not sent.
typedef WorkLocation = ({
  String? code,
  String? type,
  String? address,
  String? city,
  String? state,
  String? postalCode,
  String? country,
  double? latitude,
  double? longitude,
  double? radiusMeters,
  bool? active,
});

typedef FactoryAssignment = ({Confirmed confirmed, WorkLocation location});

WorkLocation readWorkLocation(Object? json) {
  final j = json is Map ? json : const {};
  String? text(String key) => j[key]?.toString();
  // Postgres NUMERIC can arrive as text.
  double? number(String key) => double.tryParse('${j[key]}');
  return (
    code: text('code'),
    type: text('type'),
    address: text('address'),
    city: text('city'),
    state: text('state'),
    postalCode: text('postalCode'),
    country: text('country'),
    latitude: number('latitude'),
    longitude: number('longitude'),
    radiusMeters: number('geofenceRadiusMeters'),
    active: j['isActive'] is bool ? j['isActive'] as bool : null,
  );
}

/// The current registration with its location details. Changes nothing.
Future<FactoryAssignment> factoryAssignment(
  String key, {
  required Fetch? fetch,
  required Confirmed? cached,
  required Object? cachedLocation,
  required DateTime now,
}) async {
  var raw = cachedLocation;
  final confirmed = await registrationStatus(
    key,
    fetch: fetch == null
        ? null
        : (k) async {
            final json = await fetch(k);
            raw = json['workLocation'];
            return json;
          },
    cached: cached,
    now: now,
  );
  return (confirmed: confirmed, location: readWorkLocation(raw));
}
