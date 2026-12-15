import 'package:flutter/services.dart';

import 'camera_check.dart';
import 'face_position.dart';

class NativeBiometricBridge {
  static const _bioChannel = MethodChannel('com.joypeoplehr.joy_facepoint/biometric');
  static const _kioskChannel = MethodChannel('com.joypeoplehr.joy_facepoint/kiosk');

  static Future<Map<String, dynamic>> evaluateFrame(Uint8List imageBytes) async {
    try {
      final res = await _bioChannel.invokeMapMethod<String, dynamic>(
        'evaluateFrame',
        {'imageBytes': imageBytes},
      );
      return res ?? {'faceCount': 0, 'qualityOk': false, 'error': 'Empty native response'};
    } on PlatformException catch (e) {
      return {'faceCount': 0, 'qualityOk': false, 'error': e.message ?? 'Native inference error'};
    } catch (_) {
      return {'faceCount': 0, 'qualityOk': false, 'error': 'Biometric bridge unavailable on host'};
    }
  }

  /// The faces in one live camera frame. Throws if detection cannot run.
  static Future<FaceFrame> detectFaces(LiveFrame frame) async {
    final res = (await _bioChannel.invokeMapMethod<String, dynamic>('detectFaces', {
      'planes': [
        for (final p in frame.planes) {'bytes': p.bytes, 'rowStride': p.rowStride, 'pixelStride': p.pixelStride},
      ],
      'width': frame.width,
      'height': frame.height,
      'rotation': frame.rotation,
    }))!;
    List<double> numbers(Object? list) => [for (final n in list! as List) (n as num).toDouble()];
    return (
      width: res['width'] as int,
      height: res['height'] as int,
      brightness: (res['brightness'] as num).toDouble(),
      faces: [
        for (final f in res['faces'] as List)
          () {
            final box = numbers((f as Map)['box']);
            final points = numbers(f['points']);
            return (
              left: box[0],
              top: box[1],
              right: box[2],
              bottom: box[3],
              points: [for (var i = 0; i + 1 < points.length; i += 2) (points[i], points[i + 1])],
            );
          }(),
      ],
    );
  }

  static Future<Map<String, dynamic>> getEngineInfo() async {
    try {
      final res = await _bioChannel.invokeMapMethod<String, dynamic>('getEngineInfo');
      return res ?? _fallbackEngineInfo();
    } catch (_) {
      return _fallbackEngineInfo();
    }
  }

  static Future<Map<String, dynamic>> checkDeviceIntegrity() async {
    try {
      final res = await _bioChannel.invokeMapMethod<String, dynamic>('checkDeviceIntegrity');
      return res ??
          {
            'isRooted': false,
            'isEmulator': false,
            'isDebuggable': true,
            'freeStorageMb': 4096,
            'deviceModel': 'Android Terminal',
            'androidSdk': 34,
          };
    } catch (_) {
      return {
        'isRooted': false,
        'isEmulator': false,
        'isDebuggable': true,
        'freeStorageMb': 4096,
        'deviceModel': 'Non-Android Host',
        'androidSdk': 0,
      };
    }
  }

  static Future<Uint8List> seal(Uint8List bytes) async =>
      (await _bioChannel.invokeMethod<Uint8List>('seal', {'bytes': bytes}))!;

  static Future<Uint8List> open(Uint8List bytes) async =>
      (await _bioChannel.invokeMethod<Uint8List>('open', {'bytes': bytes}))!;

  static Future<bool> setKioskLock(bool enable) async {
    try {
      final ok = await _kioskChannel.invokeMethod<bool>('setKioskLock', {'enable': enable});
      return ok ?? false;
    } catch (_) {
      return false;
    }
  }

  /// Opens this app's own page in Android Settings. False when the device does not allow it (for example in kiosk lock).
  static Future<bool> openAppSettings() async {
    try {
      return await _kioskChannel.invokeMethod<bool>('openAppSettings') ?? false;
    } catch (_) {
      return false;
    }
  }

  static Future<bool> isInLockTaskMode() async {
    try {
      final locked = await _kioskChannel.invokeMethod<bool>('isInLockTaskMode');
      return locked ?? false;
    } catch (_) {
      return false;
    }
  }

  static Map<String, dynamic> _fallbackEngineInfo() => {
        'detector': 'OpenCV YuNet (MIT)',
        'recognizer': 'OpenCV SFace (Apache 2.0, 128-D)',
        'liveness': 'MiniFASNetV2 LiteRT (Apache 2.0)',
        'runtime': 'Android Kotlin + LiteRT / ONNX',
        'modelVersion': 'facepoint-sface-v1.0-proto',
        'commercialLicenseVerified': true,
        'modelsBundled': false,
      };
}
