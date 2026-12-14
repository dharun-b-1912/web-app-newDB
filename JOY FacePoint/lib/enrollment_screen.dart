import 'dart:convert';

import 'package:camera/camera.dart';
import 'package:crypto/crypto.dart';
import 'package:flutter/material.dart';

import 'core/services/camera_check.dart';
import 'core/services/face_matcher.dart';
import 'core/services/native_biometric_bridge.dart';
import 'core/services/roster_service.dart';
import 'core/services/terminal_controller.dart';

const consentNotice =
    'I agree that my employer may store a face template made from my photo and use it on attendance '
    'terminals to record my attendance. I can ask my employer to delete it at any time.';

const _prompts = ['Look straight', 'Turn slightly left', 'Turn slightly right'];

/// Why a captured frame cannot be used for enrollment, or null to accept it.
String? captureProblem(Map<String, dynamic> eval, List<List<double>> previous) {
  final faces = eval['faceCount'] as int? ?? 0;
  if (eval['qualityOk'] != true || faces != 1) {
    return eval['error'] as String? ?? 'Exactly one face must be in the frame';
  }
  if ((eval['livenessScore'] as num? ?? 0) < 0.80) return 'Liveness check failed';
  final embedding = _embedding(eval);
  if (embedding.isEmpty) return 'No face template was produced';
  if (previous.any((p) => cosine(p, embedding) < 0.363)) return 'Not the same person';
  return null;
}

List<double> _embedding(Map<String, dynamic> eval) =>
    [for (final n in eval['embedding'] as List? ?? const []) (n as num).toDouble()];

class EnrollmentScreen extends StatefulWidget {
  final TerminalController ctrl;
  const EnrollmentScreen({super.key, required this.ctrl});

  @override
  State<EnrollmentScreen> createState() => _EnrollmentScreenState();
}

class _EnrollmentScreenState extends State<EnrollmentScreen> {
  final _pin = TextEditingController();
  final List<List<double>> _captures = [];
  CameraController? _camera;
  String? _employeeId;
  String? _message;
  bool _consented = false;
  bool _busy = false;

  @override
  void initState() {
    super.initState();
    _initCamera();
  }

  Future<void> _initCamera() async {
    try {
      final cameras = await availableCameras();
      if (cameras.isEmpty) return;
      final front = cameras.firstWhere(
        (c) => c.lensDirection == CameraLensDirection.front,
        orElse: () => cameras.first,
      );
      final camera = CameraController(front, ResolutionPreset.medium, enableAudio: false);
      await camera.initialize();
      if (!mounted) {
        await camera.dispose();
        return;
      }
      setState(() => _camera = camera);
    } catch (_) {
      if (mounted) setState(() => _message = 'Camera unavailable');
    }
  }

  @override
  void dispose() {
    _camera?.dispose();
    _pin.dispose();
    super.dispose();
  }

  void _reset() {
    _captures.clear();
    _consented = false;
  }

  Future<void> _run(Future<void> Function() action) async {
    setState(() => _busy = true);
    try {
      await action();
    } on RosterException catch (e) {
      _captures.clear();
      _message = e.message;
    } catch (_) {
      _captures.clear();
      _message = 'Something went wrong, try again';
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _capture() => _run(() async {
        final file = await _camera!.takePicture();
        final eval = await NativeBiometricBridge.evaluateFrame(await readAndDelete(file));
        _message = captureProblem(eval, _captures);
        if (_message != null) return;
        _captures.add(_embedding(eval));
        if (_captures.length < _prompts.length) return;
        await widget.ctrl.callRoster({
          'action': 'enroll',
          'adminPin': _pin.text,
          'employeeId': _employeeId,
          'embeddings': _captures,
          'modelVersion': eval['modelVersion'],
          'consentNoticeHash': sha256.convert(utf8.encode(consentNotice)).toString(),
        });
        _reset();
        _message = 'Enrolled';
      });

  Future<void> _revoke() => _run(() async {
        await widget.ctrl.callRoster({'action': 'revoke', 'adminPin': _pin.text, 'employeeId': _employeeId});
        _reset();
        _message = 'Face template removed';
      });

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Enroll employee')),
      body: ListenableBuilder(
        listenable: widget.ctrl,
        builder: (context, _) {
          final c = widget.ctrl;
          final assignable = c.roster?.assignable ?? const <Assignable>[];
          if (!c.isOnline || assignable.isEmpty) {
            return Center(
              child: Padding(
                padding: const EdgeInsets.all(24),
                child: Text(!c.isOnline
                    ? 'Enrollment needs an internet connection'
                    : c.rosterProblem ?? 'No employees are assigned to this location'),
              ),
            );
          }
          final selected = assignable.any((e) => e.employeeId == _employeeId) ? _employeeId : null;
          final enrolled = c.scopedRoster.any((e) => e.employeeId == selected);
          final ready = !_busy && selected != null && _pin.text.length == 6;
          return ListView(
            padding: const EdgeInsets.all(16),
            children: [
              TextField(
                controller: _pin,
                obscureText: true,
                keyboardType: TextInputType.number,
                maxLength: 6,
                decoration: const InputDecoration(labelText: 'Admin PIN', border: OutlineInputBorder()),
                onChanged: (_) => setState(() {}),
              ),
              DropdownButtonFormField<String>(
                initialValue: selected,
                decoration: const InputDecoration(labelText: 'Employee', border: OutlineInputBorder()),
                items: [
                  for (final e in assignable)
                    DropdownMenuItem(value: e.employeeId, child: Text('${e.employeeCode}: ${e.displayName}')),
                ],
                onChanged: _busy
                    ? null
                    : (v) => setState(() {
                          _employeeId = v;
                          _reset();
                          _message = null;
                        }),
              ),
              CheckboxListTile(
                contentPadding: EdgeInsets.zero,
                title: const Text(consentNotice, style: TextStyle(fontSize: 13)),
                value: _consented,
                onChanged: (v) => setState(() => _consented = v ?? false),
              ),
              if (_camera != null) SizedBox(height: 260, child: Center(child: CameraPreview(_camera!))),
              const SizedBox(height: 8),
              FilledButton.icon(
                onPressed: ready && _consented && _camera != null ? _capture : null,
                icon: const Icon(Icons.camera_alt),
                label: Text(_busy
                    ? 'Working...'
                    : 'Capture ${_captures.length + 1} of 3: ${_prompts[_captures.length % 3]}'),
              ),
              if (enrolled)
                TextButton(onPressed: ready ? _revoke : null, child: const Text('Revoke face template')),
              if (_message != null)
                Semantics(
                  liveRegion: true,
                  child: Padding(padding: const EdgeInsets.all(12), child: Text(_message!)),
                ),
            ],
          );
        },
      ),
    );
  }
}
