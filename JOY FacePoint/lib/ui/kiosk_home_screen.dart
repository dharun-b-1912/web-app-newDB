import 'package:flutter/material.dart';

import '../core/models/terminal_models.dart';
import 'brand.dart';
import 'motion.dart';
import 'theme.dart';

/// Idle screen of the factory kiosk. Holds no state: everything shown is passed in.
class KioskHomeScreen extends StatelessWidget {
  final String organization;
  final String location;
  final bool online;
  final DateTime now;
  final int todayCount;
  final int pendingCount;
  final String shift;

  /// Why nobody can be matched right now; scanning is disabled while set.
  final String? problem;
  final bool preview;
  final bool breaksEnabled;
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
    this.shift = '',
    this.problem,
    this.preview = false,
    this.breaksEnabled = false,
  });

  @override
  Widget build(BuildContext context) {
    final screen = MediaQuery.sizeOf(context);
    final landscape = screen.width > screen.height;
    final clock = Column(
      crossAxisAlignment: landscape ? CrossAxisAlignment.start : CrossAxisAlignment.center,
      children: [
        Text(clockText(now), style: const TextStyle(fontSize: 46, fontWeight: FontWeight.w800, color: Colors.white)),
        Text(dateText(now), style: const TextStyle(fontSize: 16, color: Colors.white70)),
      ],
    );

    return Scaffold(
      backgroundColor: FacePointColors.navy,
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
                        Column(children: [_header(), const SizedBox(height: 14), _siteBar()]),
                        Padding(
                          padding: const EdgeInsets.symmetric(vertical: 16),
                          child: landscape
                              ? Row(
                                  mainAxisAlignment: MainAxisAlignment.spaceEvenly,
                                  children: [clock, _scanTile()],
                                )
                              : Column(children: [clock, const SizedBox(height: 18), _scanTile()]),
                        ),
                        Column(
                          children: [
                            if (problem != null) _notice(problem!),
                            Entrance(index: 1, child: _actions()),
                            const SizedBox(height: 12),
                            Entrance(index: 2, child: _footer()),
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

  Widget _header() => Row(
        children: [
          const FaceMark(size: 40, color: FacePointColors.cyan),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Text('JOY FacePoint',
                    style: TextStyle(fontSize: 22, fontWeight: FontWeight.w800, color: Colors.white)),
                const Text('Factory Attendance Terminal', style: TextStyle(fontSize: 13, color: Colors.white70)),
                if (preview)
                  const Text('Preview: sample data', style: TextStyle(fontSize: 11, color: FacePointColors.warning)),
              ],
            ),
          ),
          IconButton(
            onPressed: onAdmin,
            tooltip: 'Terminal tools',
            style: IconButton.styleFrom(backgroundColor: Colors.white12),
            icon: const Icon(Icons.settings_outlined, color: Colors.white),
          ),
        ],
      );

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
                  Text(location, style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w600)),
                  Text(organization, style: const TextStyle(color: Colors.white60, fontSize: 12)),
                ],
              ),
            ),
            Icon(Icons.circle, size: 11, color: online ? const Color(0xFF22E06B) : FacePointColors.warning),
            const SizedBox(width: 6),
            Text(online ? 'Online' : 'Offline', style: const TextStyle(color: Colors.white, fontSize: 13)),
          ],
        ),
      );

  Widget _scanTile() => Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          ScanGlow(
            builder: (context, t) => Container(
            width: 176,
            height: 176,
            alignment: Alignment.center,
            decoration: BoxDecoration(
              borderRadius: BorderRadius.circular(34),
              gradient: const LinearGradient(
                begin: Alignment.topLeft,
                end: Alignment.bottomRight,
                colors: [Color(0xCC1565C0), Color(0xCC0B2E57)],
              ),
              border: Border.all(color: const Color(0xFF4FC3FF), width: 2),
              boxShadow: [BoxShadow(color: const Color(0x8833A8FF), blurRadius: 24 + 22 * t, spreadRadius: 5 * t)],
            ),
            child: const FaceMark(size: 104),
          )),
          const SizedBox(height: 18),
          const Text(
            'Scan your face\nfor attendance',
            textAlign: TextAlign.center,
            style: TextStyle(fontSize: 23, height: 1.25, fontWeight: FontWeight.w700, color: Colors.white),
          ),
        ],
      );

  Widget _actions() => Column(
        children: [
          Row(
            children: [
              _action(AttendanceAction.checkIn, 'Check-In', Icons.login, const Color(0xFF22E06B)),
              const SizedBox(width: 8),
              _action(AttendanceAction.checkOut, 'Check-Out', Icons.logout, const Color(0xFF4FA8FF)),
              const SizedBox(width: 8),
              _action(AttendanceAction.breakStart, 'Start Break', Icons.coffee, FacePointColors.warning),
              const SizedBox(width: 8),
              _action(AttendanceAction.breakEnd, 'End Break', Icons.coffee_outlined, const Color(0xFFB794F6)),
            ],
          ),
          if (!breaksEnabled)
            const Padding(
              padding: EdgeInsets.only(top: 6),
              child: Text('Breaks are not available yet', style: TextStyle(fontSize: 11, color: Colors.white54)),
            ),
        ],
      );

  Widget _action(AttendanceAction action, String label, IconData icon, Color color) {
    final isBreak = action == AttendanceAction.breakStart || action == AttendanceAction.breakEnd;
    final enabled = problem == null && (!isBreak || breaksEnabled);
    return Expanded(
      child: Semantics(
        button: true,
        enabled: enabled,
        child: Opacity(
          opacity: enabled ? 1 : 0.4,
          child: Material(
            color: const Color(0x991B3A5E),
            shape: RoundedRectangleBorder(
              borderRadius: BorderRadius.circular(14),
              side: const BorderSide(color: Color(0x554FA8FF)),
            ),
            child: InkWell(
              borderRadius: BorderRadius.circular(14),
              onTap: enabled ? () => onAction(action) : null,
              child: SizedBox(
                height: 82,
                child: Column(
                  mainAxisAlignment: MainAxisAlignment.center,
                  children: [
                    Icon(icon, size: 28, color: color),
                    const SizedBox(height: 8),
                    FittedBox(
                      child: Text(label,
                          style: const TextStyle(color: Colors.white, fontSize: 13, fontWeight: FontWeight.w700)),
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

  Widget _footer() => Column(
        children: [
          _glass(
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 9),
            child: Row(
              children: [
                const Icon(Icons.info, size: 18, color: FacePointColors.warning),
                const SizedBox(width: 8),
                Expanded(
                  child: Text(
                    [
                      if (shift.isNotEmpty) 'Shift: $shift',
                      'Today: $todayCount punches',
                      'Pending sync: $pendingCount',
                    ].join('  |  '),
                    style: const TextStyle(fontSize: 12, color: Colors.white),
                  ),
                ),
              ],
            ),
          ),
          const SizedBox(height: 8),
          const Text('Powered by JOY PeopleHR', style: TextStyle(fontSize: 12, color: Colors.white54)),
        ],
      );

  Widget _glass({required Widget child, required EdgeInsets padding}) => Container(
        width: double.infinity,
        padding: padding,
        decoration: BoxDecoration(
          color: const Color(0x80102C4C),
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
        child: Text(text, style: const TextStyle(color: FacePointColors.text, fontWeight: FontWeight.w600)),
      );
}
