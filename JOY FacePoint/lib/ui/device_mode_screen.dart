import 'package:flutter/material.dart';

import 'motion.dart';
import 'theme.dart';

/// Screen 02, route `/device-mode-selection`.
class DeviceModeScreen extends StatefulWidget {
  final Future<void> Function() onContinue;
  const DeviceModeScreen({super.key, required this.onContinue});

  @override
  State<DeviceModeScreen> createState() => _DeviceModeScreenState();
}

class _DeviceModeScreenState extends State<DeviceModeScreen> {
  // Only the shared kiosk exists on the server, so it is preselected.
  bool _kiosk = true;
  bool _busy = false;

  Future<void> _continue() async {
    if (_busy) return;
    _busy = true;
    try {
      await widget.onContinue();
    } finally {
      _busy = false;
    }
  }

  @override
  Widget build(BuildContext context) => Scaffold(
        appBar: AppBar(backgroundColor: FacePointColors.background, scrolledUnderElevation: 0),
        body: SafeArea(
          child: Center(
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 480),
              child: Column(
                children: [
                  Expanded(
                    child: ListView(
                      padding: const EdgeInsets.fromLTRB(20, 4, 20, 12),
                      children: [
                        const Text('Choose Setup Mode',
                            style: TextStyle(fontSize: 26, fontWeight: FontWeight.w800, color: FacePointColors.text)),
                        const SizedBox(height: 6),
                        const Text('How will this device be used?',
                            style: TextStyle(fontSize: 15, color: FacePointColors.textMuted)),
                        const SizedBox(height: 22),
                        Entrance(
                          child: _ModeCard(
                            icon: Icons.groups,
                            title: 'Factory Kiosk\n(Shared Device)',
                            detail: 'Single device at factory entry/exit for all employees.',
                            selected: _kiosk,
                            onTap: () => setState(() => _kiosk = true),
                          ),
                        ),
                        const SizedBox(height: 16),
                        Entrance(
                          index: 1,
                          child: _ModeCard(
                            icon: Icons.smartphone,
                            title: 'Assigned Device\n(Per Employee)',
                            detail: 'This device is assigned to a specific employee.',
                            selected: !_kiosk,
                            onTap: () => setState(() => _kiosk = false),
                          ),
                        ),
                        if (!_kiosk)
                          const Padding(
                            padding: EdgeInsets.only(top: 14),
                            child: Text(
                              'Assigned-device attendance is not available yet. Choose Factory Kiosk to continue.',
                              style: TextStyle(color: FacePointColors.error, fontSize: 13),
                            ),
                          ),
                      ],
                    ),
                  ),
                  Padding(
                    padding: const EdgeInsets.fromLTRB(20, 8, 20, 16),
                    child: PressScale(
                      child: FilledButton(
                        onPressed: _kiosk ? _continue : null,
                        child: const Row(
                          mainAxisAlignment: MainAxisAlignment.center,
                          children: [Text('Continue'), SizedBox(width: 10), Icon(Icons.arrow_forward)],
                        ),
                      ),
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
      );
}

class _ModeCard extends StatelessWidget {
  final IconData icon;
  final String title;
  final String detail;
  final bool selected;
  final VoidCallback onTap;
  const _ModeCard({
    required this.icon,
    required this.title,
    required this.detail,
    required this.selected,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) => Semantics(
        inMutuallyExclusiveGroup: true,
        checked: selected,
        button: true,
        child: AnimatedContainer(
          duration: reducedMotion(context) ? Duration.zero : const Duration(milliseconds: 200),
          decoration: BoxDecoration(
            color: selected ? const Color(0xFFEDF5FF) : Colors.white,
            borderRadius: BorderRadius.circular(16),
            border: Border.all(color: selected ? FacePointColors.blue : FacePointColors.border, width: selected ? 2 : 1),
          ),
          child: Material(
            type: MaterialType.transparency,
            child: InkWell(
              borderRadius: BorderRadius.circular(16),
              onTap: onTap,
              child: Padding(
                padding: const EdgeInsets.all(16),
                child: Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Icon(icon, size: 34, color: selected ? FacePointColors.blue : FacePointColors.navy2),
                    const SizedBox(width: 14),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(title,
                              style: const TextStyle(
                                  fontSize: 17, height: 1.3, fontWeight: FontWeight.w800, color: FacePointColors.text)),
                          const SizedBox(height: 8),
                          Text(detail, style: const TextStyle(color: FacePointColors.textMuted, height: 1.4)),
                        ],
                      ),
                    ),
                    const SizedBox(width: 8),
                    Icon(selected ? Icons.check_circle : Icons.radio_button_unchecked,
                        color: selected ? FacePointColors.blue : FacePointColors.textMuted),
                  ],
                ),
              ),
            ),
          ),
        ),
      );
}
