import 'package:flutter/material.dart';

import '../core/models/terminal_models.dart';
import '../core/services/camera_check.dart';
import 'brand.dart';
import 'motion.dart';
import 'theme.dart';

/// Screen 16: the idle factory kiosk. Shows no employee. It opens a scan; it matches and records nothing.
class KioskHomeScreen extends StatefulWidget {
  final String organization;
  final String location;
  final String terminal;

  /// The device has a network. Says nothing about the server.
  final bool online;

  /// Whether the last refresh reached the server; null before one was tried.
  final bool? serverReachable;
  final DateTime? lastSync;
  final DateTime now;
  final int pendingCount;

  /// Why nobody can be matched right now; scanning is disabled while set.
  final String? problem;

  /// What is already known about the camera without opening it.
  final CameraStatus? camera;
  final bool preview;
  final bool breaksEnabled;

  /// Opens the camera and closes it again, asking for permission if needed.
  final Future<CameraStatus> Function() checkCamera;
  final Future<void> Function(AttendanceAction) onStart;
  final VoidCallback onAdmin;

  const KioskHomeScreen({
    super.key,
    required this.organization,
    required this.location,
    required this.terminal,
    required this.online,
    required this.serverReachable,
    required this.lastSync,
    required this.now,
    required this.pendingCount,
    required this.checkCamera,
    required this.onStart,
    required this.onAdmin,
    this.problem,
    this.camera,
    this.preview = false,
    this.breaksEnabled = false,
  });

  @override
  State<KioskHomeScreen> createState() => _KioskHomeScreenState();
}

class _KioskHomeScreenState extends State<KioskHomeScreen> {
  /// Never carried over to the next person.
  AttendanceAction? _selected;
  CameraStatus? _checked;
  bool _starting = false;

  CameraStatus? get _camera => _checked ?? widget.camera;

  Future<void> _start() async {
    final action = _selected;
    if (action == null || _starting) return;
    setState(() => _starting = true);
    CameraStatus status;
    try {
      status = await widget.checkCamera();
    } catch (_) {
      status = CameraStatus.failed;
    }
    if (!mounted) return;
    setState(() {
      _checked = status;
      if (status == CameraStatus.ready) _selected = null;
      _starting = false;
    });
    if (status == CameraStatus.ready) await widget.onStart(action);
  }

  @override
  Widget build(BuildContext context) {
    final screen = MediaQuery.sizeOf(context);
    final landscape = screen.width > screen.height;
    final clock = Column(
      crossAxisAlignment: landscape ? CrossAxisAlignment.start : CrossAxisAlignment.center,
      children: [
        Text(
          clockText(widget.now),
          style: const TextStyle(fontSize: 46, fontWeight: FontWeight.w800, color: Colors.white),
        ),
        Text(
          '${dateText(widget.now)} · ${widget.now.timeZoneName}',
          textAlign: TextAlign.center,
          style: const TextStyle(fontSize: 16, color: Colors.white70),
        ),
      ],
    );

    final actions = [
      if (widget.problem != null) _notice(widget.problem!),
      if (_cameraProblem != null) _notice(_cameraProblem!),
      if (!widget.online || widget.serverReachable == false)
        _notice('Attendance is saved on this terminal and confirmed only when the server accepts it.'),
      Entrance(index: 1, child: _actions()),
    ];
    final footer = Entrance(index: 2, child: _footer());

    return KioskScaffold(
      body: FactoryBackdrop(
        child: SafeArea(
          child: Center(
            child: ConstrainedBox(
              constraints: BoxConstraints(maxWidth: landscape ? 1100 : 480),
              child: LayoutBuilder(
                builder: (context, box) => SingleChildScrollView(
                  padding: const EdgeInsets.all(18),
                  child: ConstrainedBox(
                    constraints: BoxConstraints(minHeight: box.maxHeight - 36),
                    child: Column(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        Column(children: [_header(), const SizedBox(height: 12), _siteBar()]),
                        Padding(
                          padding: const EdgeInsets.symmetric(vertical: 14),
                          // A wide screen puts the buttons beside the scan frame, so nothing needs scrolling.
                          child: landscape
                              ? Row(
                                  children: [
                                    Expanded(child: Column(children: [clock, const SizedBox(height: 16), ...actions])),
                                    const SizedBox(width: 24),
                                    Flexible(child: _scanTile()),
                                  ],
                                )
                              : Column(children: [clock, const SizedBox(height: 18), _scanTile()]),
                        ),
                        Column(
                          children: [
                            if (!landscape) ...[...actions, const SizedBox(height: 12)],
                            footer,
                          ],
                        ),
                      ],
                    ),
                  ),
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }

  String? get _cameraProblem => switch (_camera) {
    null || CameraStatus.ready => null,
    CameraStatus.denied => CameraStatus.denied.help,
    final status => 'Camera is currently unavailable. ${status.help}',
  };

  Widget _header() => Row(
    children: [
      const FaceMark(size: 40, color: FacePointColors.aiCyan),
      const SizedBox(width: 12),
      Expanded(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Text(
              'JOY FacePoint',
              style: TextStyle(fontSize: 22, fontWeight: FontWeight.w800, color: Colors.white),
            ),
            const Text('Factory Attendance Terminal', style: TextStyle(fontSize: 13, color: Colors.white70)),
            if (widget.preview)
              const Text('Preview: sample data', style: TextStyle(fontSize: 11, color: FacePointColors.warning)),
          ],
        ),
      ),
      Icon(Icons.circle, size: 11, color: widget.problem == null ? _green : FacePointColors.warning),
      const SizedBox(width: 6),
      Text(widget.problem == null ? 'Ready' : 'Attention', style: const TextStyle(color: Colors.white, fontSize: 13)),
    ],
  );

  static const _green = FacePointColors.electricLime;

  Widget _siteBar() => _glass(
    padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
    child: Row(
      children: [
        const Icon(Icons.apartment, size: 22, color: Colors.white),
        const SizedBox(width: 10),
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                widget.organization,
                style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w600),
              ),
              Text(widget.location, style: const TextStyle(color: Colors.white70, fontSize: 13)),
              if (widget.terminal.isNotEmpty)
                Text('Terminal ${widget.terminal}', style: const TextStyle(color: Colors.white54, fontSize: 11)),
            ],
          ),
        ),
      ],
    ),
  );

  Widget _scanTile() {
    final ready = widget.problem == null;
    final tile = Column(
      mainAxisSize: MainAxisSize.min,
      children: [
        ScanGlow(
          builder: (context, t) => Container(
            width: 176,
            height: 176,
            decoration: BoxDecoration(
              borderRadius: BorderRadius.circular(34),
              gradient: const LinearGradient(
                begin: Alignment.topLeft,
                end: Alignment.bottomRight,
                colors: FacePointGradients.scanning,
              ),
              boxShadow: [BoxShadow(color: FacePointColors.glassGlow, blurRadius: 24 + 22 * t, spreadRadius: 5 * t)],
            ),
            child: CustomPaint(
              foregroundPainter: const BracketPainter(FacePointColors.aiCyan, stroke: 6),
              child: Stack(
                alignment: Alignment.center,
                children: [
                  const FaceMark(size: 104),
                  // A decoration: nothing is being looked at yet.
                  if (ready)
                    Positioned(
                      top: 24 + 126 * t,
                      left: 28,
                      right: 28,
                      child: Container(height: 2, color: FacePointColors.aiCyan),
                    ),
                ],
              ),
            ),
          ),
        ),
        const SizedBox(height: 14),
        Text(
          ready ? 'Ready to Scan' : 'Not ready',
          style: const TextStyle(fontSize: 26, fontWeight: FontWeight.w800, color: Colors.white),
        ),
        const Text(
          'Choose Check-In or Check-Out, then start.',
          textAlign: TextAlign.center,
          style: TextStyle(fontSize: 14, color: Colors.white70),
        ),
        const SizedBox(height: 12),
        SizedBox(
          width: 280,
          child: PressScale(
            child: FilledButton(
              onPressed: ready && _selected != null && !_starting ? _start : null,
              style: FilledButton.styleFrom(
                minimumSize: const Size.fromHeight(58),
                disabledBackgroundColor: Colors.white12,
                disabledForegroundColor: Colors.white54,
              ),
              child: _starting
                  ? const SizedBox(width: 24, height: 24, child: CircularProgressIndicator(strokeWidth: 3))
                  : const Text('Start Face Scan', style: TextStyle(fontSize: 19, fontWeight: FontWeight.w800)),
            ),
          ),
        ),
      ],
    );
    return ConstrainedBox(constraints: const BoxConstraints(maxWidth: 300), child: tile);
  }

  Widget _actions() => Column(
    children: [
      Row(
        children: [
          _action(AttendanceAction.checkIn, 'Check-In', Icons.login, _green),
          const SizedBox(width: 8),
          _action(AttendanceAction.checkOut, 'Check-Out', Icons.logout, FacePointColors.aiCyan),
          if (widget.breaksEnabled) ...[
            const SizedBox(width: 8),
            _action(AttendanceAction.breakStart, 'Start Break', Icons.coffee, FacePointColors.warning),
            const SizedBox(width: 8),
            _action(AttendanceAction.breakEnd, 'End Break', Icons.coffee_outlined, FacePointColors.primaryGreen),
          ],
        ],
      ),
      if (!widget.breaksEnabled)
        const Padding(
          padding: EdgeInsets.only(top: 6),
          child: Text(
            'Breaks are not available on this terminal yet',
            style: TextStyle(fontSize: 11, color: Colors.white54),
          ),
        ),
    ],
  );

  Widget _action(AttendanceAction action, String label, IconData icon, Color color) {
    final enabled = widget.problem == null;
    final chosen = _selected == action;
    return Expanded(
      child: Semantics(
        button: true,
        enabled: enabled,
        selected: chosen,
        child: Opacity(
          opacity: enabled ? 1 : 0.4,
          child: Material(
            color: chosen ? FacePointColors.deepEmerald : FacePointColors.glassElevated,
            shape: RoundedRectangleBorder(
              borderRadius: BorderRadius.circular(14),
              side: BorderSide(color: chosen ? FacePointColors.aiCyan : FacePointColors.glassBorder, width: chosen ? 2 : 1),
            ),
            child: InkWell(
              borderRadius: BorderRadius.circular(14),
              onTap: enabled ? () => setState(() => _selected = action) : null,
              child: SizedBox(
                height: 76,
                child: Column(
                  mainAxisAlignment: MainAxisAlignment.center,
                  children: [
                    Icon(chosen ? Icons.check_circle : icon, size: 28, color: chosen ? Colors.white : color),
                    const SizedBox(height: 8),
                    FittedBox(
                      child: Text(
                        label,
                        style: const TextStyle(color: Colors.white, fontSize: 13, fontWeight: FontWeight.w700),
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }

  Widget _footer() {
    final (server, serverColor) = !widget.online
        ? ('No network', FacePointColors.warning)
        : switch (widget.serverReachable) {
            true => ('Backend connected', _green),
            false => ('Backend unavailable', FacePointColors.warning),
            null => ('Backend not checked', Colors.white54),
          };
    final sync = widget.lastSync?.toLocal();
    final camera = _camera;
    Widget item(IconData icon, Color color, String text) => Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        Icon(icon, size: 16, color: color),
        const SizedBox(width: 6),
        Flexible(
          child: Text(text, style: const TextStyle(fontSize: 12, color: Colors.white)),
        ),
      ],
    );
    return Column(
      children: [
        _glass(
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 9),
          child: Wrap(
            spacing: 16,
            runSpacing: 6,
            alignment: WrapAlignment.center,
            children: [
              item(Icons.cloud_outlined, serverColor, server),
              item(
                Icons.photo_camera_front_outlined,
                camera == CameraStatus.ready ? _green : Colors.white54,
                camera == null
                    ? 'Camera checked on start'
                    : camera == CameraStatus.ready
                    ? 'Camera ready'
                    : 'Camera attention required',
              ),
              item(
                Icons.sync,
                widget.pendingCount == 0 ? Colors.white54 : FacePointColors.warning,
                '${widget.pendingCount} waiting to sync',
              ),
              item(
                Icons.history,
                Colors.white54,
                sync == null ? 'Never synced' : 'Last sync ${dateText(sync)}, ${clockText(sync)}',
              ),
            ],
          ),
        ),
        const SizedBox(height: 4),
        Wrap(
          alignment: WrapAlignment.center,
          crossAxisAlignment: WrapCrossAlignment.center,
          spacing: 12,
          children: [
            const Text('Powered by JOY PeopleHR', style: TextStyle(fontSize: 12, color: Colors.white54)),
            TextButton(
              onPressed: widget.onAdmin,
              style: TextButton.styleFrom(foregroundColor: Colors.white54),
              child: const Text('Admin access', style: TextStyle(fontSize: 12)),
            ),
          ],
        ),
      ],
    );
  }

  Widget _glass({required Widget child, required EdgeInsets padding}) => Container(
    width: double.infinity,
    padding: padding,
    decoration: BoxDecoration(
      color: FacePointColors.glassCardFaint,
      borderRadius: BorderRadius.circular(14),
      border: Border.all(color: Colors.white12),
    ),
    child: child,
  );

  Widget _notice(String text) => Container(
    width: double.infinity,
    margin: const EdgeInsets.only(bottom: 10),
    padding: const EdgeInsets.all(12),
    decoration: BoxDecoration(color: FacePointColors.warning, borderRadius: BorderRadius.circular(12)),
    child: Text(
      text,
      style: const TextStyle(color: FacePointColors.lightPrimaryText, fontWeight: FontWeight.w600),
    ),
  );
}
