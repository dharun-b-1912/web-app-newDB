import 'package:flutter/material.dart';

import '../core/models/terminal_models.dart';
import 'theme.dart';

/// Idle screen of the factory kiosk. Holds no state: everything shown is passed in.
class KioskHomeScreen extends StatelessWidget {
  final String organization;
  final String location;
  final bool online;
  final DateTime now;
  final int todayCount;
  final int pendingCount;

  /// Why nobody can be matched right now; scanning is disabled while set.
  final String? problem;
  final bool preview;
  final void Function(AttendanceAction) onAction;
  final VoidCallback onAdmin;

  const KioskHomeScreen({
    super.key,
    required this.organization,
    required this.location,
    required this.online,
    required this.now,
    required this.todayCount,
    required this.pendingCount,
    required this.onAction,
    required this.onAdmin,
    this.problem,
    this.preview = false,
  });

  @override
  Widget build(BuildContext context) {
    final landscape = MediaQuery.sizeOf(context).width > MediaQuery.sizeOf(context).height;
    final clock = Column(
      mainAxisSize: MainAxisSize.min,
      children: [
        Text(clockText(now), style: const TextStyle(fontSize: 46, fontWeight: FontWeight.w800, color: Colors.white)),
        Text(dateText(now), style: const TextStyle(fontSize: 16, color: Colors.white70)),
      ],
    );
    final scanTarget = Column(
      mainAxisSize: MainAxisSize.min,
      children: [
        Container(
          width: 148,
          height: 148,
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(32),
            border: Border.all(color: FacePointColors.cyan, width: 3),
            color: FacePointColors.cyan.withValues(alpha: 0.08),
          ),
          child: const Icon(Icons.person, size: 92, color: FacePointColors.cyan),
        ),
        const SizedBox(height: 16),
        const Text(
          'Scan your face\nfor attendance',
          textAlign: TextAlign.center,
          style: TextStyle(fontSize: 22, fontWeight: FontWeight.w700, color: Colors.white),
        ),
      ],
    );
    final actions = Column(
      mainAxisSize: MainAxisSize.min,
      children: [
        if (problem != null) _Notice(problem!),
        // Break buttons stay out until the server accepts break punches.
        Row(
          children: [
            _action(AttendanceAction.checkIn, Icons.login, FacePointColors.success),
            const SizedBox(width: 12),
            _action(AttendanceAction.checkOut, Icons.logout, FacePointColors.blue),
          ],
        ),
        const SizedBox(height: 14),
        Text(
          'Today: $todayCount punches  •  Pending sync: $pendingCount',
          style: const TextStyle(fontSize: 13, color: Colors.white70),
        ),
        const SizedBox(height: 4),
        const Text('Powered by JOY PeopleHR', style: TextStyle(fontSize: 12, color: Colors.white54)),
      ],
    );

    return Scaffold(
      body: DecoratedBox(
        decoration: const BoxDecoration(
          gradient: LinearGradient(
            begin: Alignment.topCenter,
            end: Alignment.bottomCenter,
            colors: [FacePointColors.navy2, FacePointColors.navy],
          ),
        ),
        child: SafeArea(
          child: LayoutBuilder(
            builder: (context, box) => SingleChildScrollView(
              padding: const EdgeInsets.all(20),
              child: ConstrainedBox(
                constraints: BoxConstraints(minHeight: box.maxHeight - 40),
                child: Column(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    Column(
                      children: [
                        _header(),
                        if (preview)
                          const Padding(
                            padding: EdgeInsets.only(top: 6),
                            child: Text('Preview: sample data', style: TextStyle(fontSize: 12, color: FacePointColors.warning)),
                          ),
                        const SizedBox(height: 14),
                        _siteBar(),
                      ],
                    ),
                    if (landscape)
                      Row(
                        children: [
                          Expanded(child: Column(children: [clock, const SizedBox(height: 24), actions])),
                          Expanded(child: scanTarget),
                        ],
                      )
                    else ...[
                      Padding(padding: const EdgeInsets.symmetric(vertical: 20), child: clock),
                      scanTarget,
                      Padding(padding: const EdgeInsets.only(top: 24), child: actions),
                    ],
                    const SizedBox.shrink(),
                  ],
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }

  Widget _header() => Row(
        children: [
          const Icon(Icons.center_focus_strong, color: FacePointColors.cyan, size: 36),
          const SizedBox(width: 10),
          const Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text('JOY FacePoint', style: TextStyle(fontSize: 20, fontWeight: FontWeight.w800, color: Colors.white)),
                Text('Factory Attendance Terminal', style: TextStyle(fontSize: 12, color: Colors.white70)),
              ],
            ),
          ),
          IconButton(
            onPressed: onAdmin,
            tooltip: 'Terminal tools',
            icon: const Icon(Icons.settings, color: Colors.white),
          ),
        ],
      );

  Widget _siteBar() => Container(
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
        decoration: BoxDecoration(color: Colors.white10, borderRadius: BorderRadius.circular(12)),
        child: Row(
          children: [
            const Icon(Icons.location_on_outlined, size: 20, color: Colors.white70),
            const SizedBox(width: 8),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(location, style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w600)),
                  Text(organization, style: const TextStyle(color: Colors.white60, fontSize: 12)),
                ],
              ),
            ),
            Icon(Icons.circle, size: 10, color: online ? FacePointColors.success : FacePointColors.warning),
            const SizedBox(width: 6),
            Text(online ? 'Online' : 'Offline', style: const TextStyle(color: Colors.white, fontSize: 13)),
          ],
        ),
      );

  Widget _action(AttendanceAction action, IconData icon, Color color) => Expanded(
        child: FilledButton(
          onPressed: problem == null ? () => onAction(action) : null,
          style: FilledButton.styleFrom(
            backgroundColor: color,
            disabledBackgroundColor: Colors.white12,
            disabledForegroundColor: Colors.white38,
            minimumSize: const Size.fromHeight(84),
          ),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [Icon(icon, size: 28), const SizedBox(height: 6), Text(action.label)],
          ),
        ),
      );
}

class _Notice extends StatelessWidget {
  final String text;
  const _Notice(this.text);

  @override
  Widget build(BuildContext context) => Container(
        width: double.infinity,
        margin: const EdgeInsets.only(bottom: 12),
        padding: const EdgeInsets.all(12),
        decoration: BoxDecoration(color: FacePointColors.warning, borderRadius: BorderRadius.circular(12)),
        child: Text(text, style: const TextStyle(color: FacePointColors.text, fontWeight: FontWeight.w600)),
      );
}
