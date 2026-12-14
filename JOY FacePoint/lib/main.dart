import 'package:camera/camera.dart';
import 'package:flutter/material.dart';
import 'core/models/terminal_models.dart';
import 'core/services/terminal_controller.dart';

void main() {
  WidgetsFlutterBinding.ensureInitialized();
  runApp(const JoyFacePointApp());
}

class JoyFacePointApp extends StatefulWidget {
  const JoyFacePointApp({super.key});

  @override
  State<JoyFacePointApp> createState() => _JoyFacePointAppState();
}

class _JoyFacePointAppState extends State<JoyFacePointApp> {
  final TerminalController _ctrl = TerminalController();
  int _tab = 0;

  @override
  void initState() {
    super.initState();
    _ctrl.initialize();
  }

  @override
  void dispose() {
    _ctrl.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'JOY FacePoint',
      debugShowCheckedModeBanner: false,
      theme: ThemeData(
        colorScheme: ColorScheme.fromSeed(seedColor: const Color(0xFF0F2D59)),
        useMaterial3: true,
      ),
      home: ListenableBuilder(
        listenable: _ctrl,
        builder: (context, _) {
          final screens = [
            _FaceScanScreen(ctrl: _ctrl),
            _AttendanceScreen(ctrl: _ctrl),
            _ShiftOtScreen(ctrl: _ctrl),
            _SyncStatusScreen(ctrl: _ctrl),
            _DeviceHealthScreen(ctrl: _ctrl),
            _AuditLogsScreen(ctrl: _ctrl),
          ];
          return Scaffold(
            appBar: AppBar(
              backgroundColor: const Color(0xFF0F2D59),
              foregroundColor: Colors.white,
              title: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const Text('JOY FacePoint Terminal', style: TextStyle(fontSize: 16, fontWeight: FontWeight.bold)),
                  Text(
                    '${_ctrl.config.organizationName} • ${_ctrl.config.terminalId}',
                    style: const TextStyle(fontSize: 11, color: Color(0xFFCBD5E1)),
                  ),
                ],
              ),
              actions: [
                Padding(
                  padding: const EdgeInsets.only(right: 12),
                  child: Chip(
                    backgroundColor: _ctrl.isOnline ? const Color(0xFFDCFCE7) : const Color(0xFFFEF3C7),
                    label: Text(
                      _ctrl.isOnline ? 'Online' : 'Offline',
                      style: TextStyle(
                        fontSize: 11,
                        fontWeight: FontWeight.bold,
                        color: _ctrl.isOnline ? const Color(0xFF166534) : const Color(0xFF92400E),
                      ),
                    ),
                  ),
                ),
              ],
            ),
            body: screens[_tab],
            bottomNavigationBar: NavigationBar(
              selectedIndex: _tab,
              onDestinationSelected: (i) => setState(() => _tab = i),
              destinations: const [
                NavigationDestination(icon: Icon(Icons.face_retouching_natural), label: 'Face Scan'),
                NavigationDestination(icon: Icon(Icons.how_to_reg), label: 'Attendance'),
                NavigationDestination(icon: Icon(Icons.schedule), label: 'Shift & OT'),
                NavigationDestination(icon: Icon(Icons.sync), label: 'Sync'),
                NavigationDestination(icon: Icon(Icons.health_and_safety), label: 'Health'),
                NavigationDestination(icon: Icon(Icons.receipt_long), label: 'Audit'),
              ],
            ),
          );
        },
      ),
    );
  }
}

class _FaceScanScreen extends StatefulWidget {
  final TerminalController ctrl;
  const _FaceScanScreen({required this.ctrl});

  @override
  State<_FaceScanScreen> createState() => _FaceScanScreenState();
}

class _FaceScanScreenState extends State<_FaceScanScreen> {
  AttendanceAction _action = AttendanceAction.checkIn;
  int _selectedIdx = 0;
  CameraController? _cameraCtrl;
  bool _cameraReady = false;
  bool _isCapturing = false;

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
        (cam) => cam.lensDirection == CameraLensDirection.front,
        orElse: () => cameras.first,
      );
      final ctrl = CameraController(front, ResolutionPreset.medium, enableAudio: false);
      await ctrl.initialize();
      if (!mounted) {
        await ctrl.dispose();
        return;
      }
      setState(() {
        _cameraCtrl = ctrl;
        _cameraReady = true;
      });
    } catch (_) {
      // Camera unavailable on test/non-Android hosts; fallback viewport remains active.
    }
  }

  @override
  void dispose() {
    _cameraCtrl?.dispose();
    super.dispose();
  }

  Future<void> _captureAndVerify() async {
    final cam = _cameraCtrl;
    if (cam == null || !cam.value.isInitialized || _isCapturing) return;
    setState(() => _isCapturing = true);
    try {
      final file = await cam.takePicture();
      final bytes = await file.readAsBytes();
      await widget.ctrl.verifyCapturedFrameAndRecord(
        imageBytes: bytes,
        action: _action,
      );
    } finally {
      if (mounted) setState(() => _isCapturing = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final c = widget.ctrl;
    final roster = c.scopedRoster;
    final candidate = roster[_selectedIdx];

    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        Card(
          child: Padding(
            padding: const EdgeInsets.all(14),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Text('Operating Mode', style: TextStyle(fontWeight: FontWeight.bold)),
                const SizedBox(height: 8),
                SegmentedButton<TerminalMode>(
                  segments: TerminalMode.values
                      .map((m) => ButtonSegment(value: m, label: Text(m == TerminalMode.factoryKiosk ? 'Mode A: Kiosk' : 'Mode B: Assigned')))
                      .toList(),
                  selected: {c.config.mode},
                  onSelectionChanged: (s) => c.setMode(s.first),
                ),
                const SizedBox(height: 8),
                Text(c.config.mode.label, style: const TextStyle(fontSize: 12, color: Colors.black54)),
              ],
            ),
          ),
        ),
        const SizedBox(height: 12),
        Container(
          height: 220,
          clipBehavior: Clip.antiAlias,
          decoration: BoxDecoration(
            color: const Color(0xFF0F172A),
            borderRadius: BorderRadius.circular(14),
            border: Border.all(color: const Color(0xFF38BDF8), width: 2),
          ),
          child: _cameraReady && _cameraCtrl != null
              ? Stack(
                  fit: StackFit.expand,
                  children: [
                    CameraPreview(_cameraCtrl!),
                    Positioned(
                      left: 10,
                      bottom: 10,
                      child: Container(
                        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                        decoration: BoxDecoration(
                          color: Colors.black54,
                          borderRadius: BorderRadius.circular(8),
                        ),
                        child: Text(
                          '${c.config.workLocationName} • Scoped: ${roster.length}',
                          style: const TextStyle(color: Colors.white, fontSize: 11),
                        ),
                      ),
                    ),
                  ],
                )
              : Center(
                  child: Column(
                    mainAxisAlignment: MainAxisAlignment.center,
                    children: [
                      const Icon(Icons.face_retouching_natural, size: 56, color: Color(0xFF38BDF8)),
                      const SizedBox(height: 8),
                      Text(
                        c.engineInfo['detector']?.toString() ?? 'OpenCV YuNet + SFace + MiniFASNetV2',
                        style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w600),
                      ),
                      const SizedBox(height: 4),
                      Text(
                        '${c.config.workLocationName} • Scoped Roster: ${roster.length} enrolled',
                        style: const TextStyle(color: Color(0xFF94A3B8), fontSize: 12),
                      ),
                    ],
                  ),
                ),
        ),
        const SizedBox(height: 12),
        DropdownButtonFormField<int>(
          initialValue: _selectedIdx,
          decoration: const InputDecoration(
            labelText: 'Prototype Target (1:N Scoped Roster)',
            border: OutlineInputBorder(),
          ),
          items: List.generate(
            roster.length,
            (i) => DropdownMenuItem(value: i, child: Text('${roster[i].employeeCode} — ${roster[i].displayName}')),
          ),
          onChanged: (v) => setState(() => _selectedIdx = v ?? 0),
        ),
        const SizedBox(height: 12),
        Wrap(
          spacing: 8,
          children: AttendanceAction.values.map((a) {
            return ChoiceChip(
              label: Text(a.label),
              selected: _action == a,
              onSelected: (_) => setState(() => _action = a),
            );
          }).toList(),
        ),
        const SizedBox(height: 14),
        if (_cameraReady) ...[
          FilledButton.icon(
            onPressed: _isCapturing ? null : _captureAndVerify,
            icon: const Icon(Icons.camera_alt),
            label: Text(_isCapturing ? 'Analyzing Frame...' : 'Capture & Verify Live Face (${_action.label})'),
          ),
          const SizedBox(height: 8),
        ],
        FilledButton.icon(
          onPressed: () => c.runScopedVerificationAndRecord(candidate: candidate, action: _action),
          icon: const Icon(Icons.verified_user),
          label: Text('Verify Face & Record ${_action.label}'),
        ),
        if (c.statusBanner != null) ...[
          const SizedBox(height: 12),
          Card(
            color: const Color(0xFFECFDF5),
            child: Padding(
              padding: const EdgeInsets.all(12),
              child: Text(c.statusBanner!, style: const TextStyle(color: Color(0xFF065F46), fontWeight: FontWeight.w600)),
            ),
          ),
        ],
      ],
    );
  }
}

class _AttendanceScreen extends StatelessWidget {
  final TerminalController ctrl;
  const _AttendanceScreen({required this.ctrl});

  @override
  Widget build(BuildContext context) {
    final ev = ctrl.lastEvidence;
    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        if (ev == null)
          const Card(child: Padding(padding: EdgeInsets.all(16), child: Text('No verification captured yet in this session. Use Face Scan tab.')))
        else
          Card(
            child: ListTile(
              leading: const Icon(Icons.check_circle, color: Color(0xFF16A34A), size: 36),
              title: Text('${ev.employeeCode} — ${ev.employeeName}', style: const TextStyle(fontWeight: FontWeight.bold)),
              subtitle: Text(
                'Shift: ${ev.shiftName} (${ev.shiftTiming})\n'
                'SFace Similarity: ${ev.similarityScore.toStringAsFixed(2)} | MiniFASNet Liveness: ${ev.livenessScore.toStringAsFixed(2)}',
              ),
            ),
          ),
        const SizedBox(height: 12),
        const Text('Recent Terminal Captures', style: TextStyle(fontWeight: FontWeight.bold)),
        const SizedBox(height: 6),
        ...ctrl.events.take(10).map((e) => Card(
              child: ListTile(
                title: Text('${e.employeeCode} • ${e.action.label}'),
                subtitle: Text('${e.capturedAtIso}\nConfidence: ${e.confidenceLevel}'),
                trailing: Text(e.syncStatus.code, style: const TextStyle(fontWeight: FontWeight.bold)),
              ),
            )),
      ],
    );
  }
}

class _ShiftOtScreen extends StatelessWidget {
  final TerminalController ctrl;
  const _ShiftOtScreen({required this.ctrl});

  @override
  Widget build(BuildContext context) {
    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        const Text('Terminal Scoped Shifts & OT Policy', style: TextStyle(fontSize: 16, fontWeight: FontWeight.bold)),
        const SizedBox(height: 8),
        ...ctrl.scopedRoster.map((e) => Card(
              child: ListTile(
                leading: const Icon(Icons.badge),
                title: Text('${e.employeeCode} — ${e.displayName}'),
                subtitle: Text('${e.shiftName}\n${e.shiftTiming}'),
              ),
            )),
      ],
    );
  }
}

class _SyncStatusScreen extends StatelessWidget {
  final TerminalController ctrl;
  const _SyncStatusScreen({required this.ctrl});

  @override
  Widget build(BuildContext context) {
    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        Row(
          children: [
            _kpi('Local', '${ctrl.totalCount}', Colors.indigo),
            const SizedBox(width: 8),
            _kpi('Synced', '${ctrl.syncedCount}', Colors.green),
            const SizedBox(width: 8),
            _kpi('Pending', '${ctrl.pendingCount}', Colors.orange),
          ],
        ),
        const SizedBox(height: 14),
        FilledButton.icon(
          onPressed: ctrl.syncPendingQueue,
          icon: const Icon(Icons.cloud_upload),
          label: const Text('Synchronize Pending Queue'),
        ),
      ],
    );
  }

  Widget _kpi(String label, String val, Color c) => Expanded(
        child: Card(
          child: Padding(
            padding: const EdgeInsets.all(12),
            child: Column(
              children: [
                Text(val, style: TextStyle(fontSize: 22, fontWeight: FontWeight.bold, color: c)),
                Text(label, style: const TextStyle(fontSize: 12)),
              ],
            ),
          ),
        ),
      );
}

class _DeviceHealthScreen extends StatelessWidget {
  final TerminalController ctrl;
  const _DeviceHealthScreen({required this.ctrl});

  @override
  Widget build(BuildContext context) {
    final d = ctrl.deviceIntegrity;
    final eng = ctrl.engineInfo;
    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        Card(
          child: SwitchListTile(
            title: const Text('Mode A — Android Kiosk Lock'),
            subtitle: Text(ctrl.isKioskLocked ? 'Locked to JOY FacePoint' : 'Unlocked'),
            value: ctrl.isKioskLocked,
            onChanged: ctrl.toggleKioskLock,
          ),
        ),
        const SizedBox(height: 8),
        Card(
          child: Column(
            children: [
              ListTile(title: const Text('Detector'), trailing: Text('${eng['detector'] ?? '—'}')),
              ListTile(title: const Text('Recognizer'), trailing: Text('${eng['recognizer'] ?? '—'}')),
              ListTile(title: const Text('Liveness'), trailing: Text('${eng['liveness'] ?? '—'}')),
              ListTile(title: const Text('Device Model'), trailing: Text('${d['deviceModel'] ?? '—'}')),
              ListTile(title: const Text('Rooted'), trailing: Text('${d['isRooted'] ?? false}')),
              ListTile(title: const Text('Free Storage'), trailing: Text('${d['freeStorageMb'] ?? 0} MB')),
            ],
          ),
        ),
      ],
    );
  }
}

class _AuditLogsScreen extends StatelessWidget {
  final TerminalController ctrl;
  const _AuditLogsScreen({required this.ctrl});

  @override
  Widget build(BuildContext context) {
    return ListView.builder(
      padding: const EdgeInsets.all(16),
      itemCount: ctrl.events.length,
      itemBuilder: (_, i) {
        final e = ctrl.events[i];
        return Card(
          child: ListTile(
            title: Text('#${e.monotonicSeq} • ${e.employeeCode} (${e.action.code})'),
            subtitle: Text('ID: ${e.eventId}\nSig: ${e.payloadSignature.substring(0, 16)}...\n${e.syncNote ?? ''}'),
            trailing: Text(e.syncStatus.code),
          ),
        );
      },
    );
  }
}
