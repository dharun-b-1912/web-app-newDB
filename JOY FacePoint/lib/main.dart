import 'dart:async';

import 'package:camera/camera.dart';
import 'package:flutter/material.dart';

import 'core/models/terminal_models.dart';
import 'core/services/terminal_controller.dart';
import 'ui/kiosk_home_screen.dart';
import 'ui/preview_data.dart';
import 'ui/result_screen.dart';
import 'ui/scan_screen.dart';
import 'ui/theme.dart';
import 'ui/tools_screen.dart';

void main() {
  WidgetsFlutterBinding.ensureInitialized();
  runApp(const JoyFacePointApp());
}

class JoyFacePointApp extends StatefulWidget {
  /// Sample data, clearly labelled, nothing recorded.
  final bool preview;
  const JoyFacePointApp({super.key, this.preview = const bool.fromEnvironment('FACEPOINT_PREVIEW')});

  @override
  State<JoyFacePointApp> createState() => _JoyFacePointAppState();
}

class _JoyFacePointAppState extends State<JoyFacePointApp> {
  final TerminalController _ctrl = TerminalController();

  @override
  void initState() {
    super.initState();
    // Preview must not touch the real queue, roster or network.
    if (!widget.preview) _ctrl.initialize();
  }

  @override
  void dispose() {
    _ctrl.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => MaterialApp(
        title: 'JOY FacePoint',
        debugShowCheckedModeBanner: false,
        theme: facePointTheme(),
        home: _Kiosk(ctrl: _ctrl, preview: widget.preview),
      );
}

class _Kiosk extends StatefulWidget {
  final TerminalController ctrl;
  final bool preview;
  const _Kiosk({required this.ctrl, required this.preview});

  @override
  State<_Kiosk> createState() => _KioskState();
}

class _KioskState extends State<_Kiosk> {
  late final Timer _clock;

  @override
  void initState() {
    super.initState();
    _clock = Timer.periodic(const Duration(seconds: 10), (_) => setState(() {}));
  }

  @override
  void dispose() {
    _clock.cancel();
    super.dispose();
  }

  void _push(Widget page) => Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => page));

  @override
  Widget build(BuildContext context) => ListenableBuilder(
        listenable: widget.ctrl,
        builder: (context, _) {
          final c = widget.ctrl;
          final preview = widget.preview;
          final now = DateTime.now();
          final location = preview ? previewLocation : c.config.workLocationName;
          return KioskHomeScreen(
            organization: preview ? previewOrganization : c.config.organizationName,
            location: location,
            online: c.isOnline,
            now: now,
            todayCount: c.events.where((e) => DateUtils.isSameDay(DateTime.tryParse(e.capturedAtIso)?.toLocal(), now)).length,
            pendingCount: c.pendingCount,
            problem: preview ? null : c.rosterProblem,
            preview: preview,
            onAction: (action) => _push(_ScanPage(ctrl: c, action: action, location: location, preview: preview)),
            onAdmin: () => _push(ToolsScreen(ctrl: c)),
          );
        },
      );
}

class _ScanPage extends StatefulWidget {
  final TerminalController ctrl;
  final AttendanceAction action;
  final String location;
  final bool preview;
  const _ScanPage({required this.ctrl, required this.action, required this.location, required this.preview});

  @override
  State<_ScanPage> createState() => _ScanPageState();
}

class _ScanPageState extends State<_ScanPage> {
  CameraController? _camera;
  bool _cameraFailed = false;
  bool _busy = false;

  @override
  void initState() {
    super.initState();
    if (!widget.preview) _initCamera();
  }

  Future<void> _initCamera() async {
    try {
      final cameras = await availableCameras();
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
      if (mounted) setState(() => _cameraFailed = true);
    }
  }

  @override
  void dispose() {
    _camera?.dispose();
    super.dispose();
  }

  Future<void> _capture() async {
    if (_busy) return;
    setState(() => _busy = true);
    ScanResult result;
    try {
      result = widget.preview
          ? previewResult(widget.action)
          : await widget.ctrl.verifyCapturedFrameAndRecord(
              imageBytes: await (await _camera!.takePicture()).readAsBytes(),
              action: widget.action,
            );
    } catch (_) {
      result = ScanResult.refused(widget.action, 'The scan could not be completed. Please try again.', DateTime.now());
    }
    if (!mounted) return;
    Navigator.of(context).pushReplacement(MaterialPageRoute<void>(
      builder: (resultContext) => ResultScreen(
        result: result,
        location: widget.location,
        onDone: () => Navigator.of(resultContext).pop(),
      ),
    ));
  }

  Widget _preview() {
    final size = _camera?.value.previewSize;
    if (size == null) {
      return Center(
        child: Text(
          widget.preview ? 'Preview: no camera' : (_cameraFailed ? 'Camera unavailable' : 'Starting camera...'),
          style: const TextStyle(color: Colors.white70),
        ),
      );
    }
    // previewSize is reported in sensor (landscape) orientation.
    return ClipRect(
      child: FittedBox(
        fit: BoxFit.cover,
        child: SizedBox(width: size.height, height: size.width, child: CameraPreview(_camera!)),
      ),
    );
  }

  @override
  Widget build(BuildContext context) => PopScope(
        canPop: !_busy,
        child: ScanScreen(
          action: widget.action,
          camera: _preview(),
          busy: _busy,
          onCapture: widget.preview || _camera != null ? _capture : null,
          onClose: () => Navigator.of(context).pop(),
        ),
      );
}
