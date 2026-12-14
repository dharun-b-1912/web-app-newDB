import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../core/models/terminal_models.dart';
import 'brand.dart';
import 'motion.dart';
import 'onboarding_widgets.dart';
import 'theme.dart';

export '../core/models/terminal_models.dart' show DeviceMode;

const _savedKey = 'facepoint_device_mode';

/// Screen 02, route `/device-mode-selection`. Choosing a mode registers nothing.
class DeviceModeScreen extends StatefulWidget {
  final Future<void> Function(DeviceMode) onContinue;
  const DeviceModeScreen({super.key, required this.onContinue});

  @override
  State<DeviceModeScreen> createState() => _DeviceModeScreenState();
}

class _DeviceModeScreenState extends State<DeviceModeScreen> {
  DeviceMode? _selected;
  bool _busy = false;

  @override
  void initState() {
    super.initState();
    _restore();
  }

  Future<void> _restore() async {
    final saved = (await SharedPreferences.getInstance()).getString(_savedKey);
    // A tap made while loading wins over the saved value.
    if (mounted && _selected == null) setState(() => _selected = DeviceMode.parse(saved));
  }

  Future<void> _select(DeviceMode mode) async {
    if (_selected == mode) return;
    HapticFeedback.selectionClick();
    setState(() => _selected = mode);
    (await SharedPreferences.getInstance()).setString(_savedKey, mode.value);
  }

  Future<void> _continue() async {
    final mode = _selected;
    if (mode == null || _busy) return;
    _busy = true;
    try {
      await widget.onContinue(mode);
    } finally {
      _busy = false;
    }
  }

  @override
  Widget build(BuildContext context) {
    final size = MediaQuery.sizeOf(context);
    final twoColumns = size.width >= 700;
    final cards = [
      for (final (i, mode) in DeviceMode.values.indexed)
        Entrance(
          index: i + 2,
          child: _ModeCard(
            mode: mode,
            selected: _selected == mode,
            onTap: () => _select(mode),
            onLearnMore: () => _learnMore(mode),
          ),
        ),
    ];

    return Scaffold(
      backgroundColor: FacePointColors.navy,
      body: Stack(
        fit: StackFit.expand,
        children: [
          const Entrance(
            duration: Duration(milliseconds: 300),
            offsetY: 0,
            child: FactoryBackdrop(lamps: false, child: SizedBox.expand()),
          ),
          SafeArea(
            child: Center(
              child: ConstrainedBox(
                constraints: BoxConstraints(maxWidth: twoColumns ? 900 : 480),
                child: Column(
                  children: [
                    const OnboardingHeader(step: 1),
                    Expanded(
                      child: ListView(
                        padding: const EdgeInsets.fromLTRB(18, 18, 18, 8),
                        children: [
                          const Entrance(index: 1, child: _Title()),
                          const SizedBox(height: 18),
                          if (twoColumns)
                            Row(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Expanded(child: cards[0]),
                                const SizedBox(width: 16),
                                Expanded(child: cards[1]),
                              ],
                            )
                          else ...[
                            cards[0],
                            const SizedBox(height: 14),
                            cards[1],
                          ],
                        ],
                      ),
                    ),
                    Padding(
                      padding: const EdgeInsets.fromLTRB(18, 8, 18, 14),
                      child: Column(
                        children: [
                          if (_selected == DeviceMode.assignedDevice)
                            const Padding(
                              padding: EdgeInsets.only(bottom: 8),
                              child: Text(
                                'Registration for assigned devices is not available yet.',
                                textAlign: TextAlign.center,
                                style: TextStyle(color: FacePointColors.warning, fontSize: 13),
                              ),
                            ),
                          Entrance(index: 4, child: ContinueButton(onPressed: _selected == null ? null : _continue)),
                        ],
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }

  void _learnMore(DeviceMode mode) => showModalBottomSheet<void>(
        context: context,
        showDragHandle: true,
        isScrollControlled: true,
        builder: (context) => SafeArea(
          child: SingleChildScrollView(
            padding: const EdgeInsets.fromLTRB(24, 0, 24, 24),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text('About ${mode.label}',
                    style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w800, color: FacePointColors.text)),
                const SizedBox(height: 8),
                for (final point in _Copy.of(mode).details)
                  Padding(
                    padding: const EdgeInsets.only(top: 10),
                    child: Row(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        const Icon(Icons.check, size: 18, color: FacePointColors.success),
                        const SizedBox(width: 10),
                        Expanded(child: Text(point)),
                      ],
                    ),
                  ),
              ],
            ),
          ),
        ),
      );
}

class _Title extends StatelessWidget {
  const _Title();

  @override
  Widget build(BuildContext context) => const Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text('Choose Device Mode', style: TextStyle(fontSize: 26, fontWeight: FontWeight.w800, color: Colors.white)),
          SizedBox(height: 6),
          Text('How will this device be used at your organization?',
              style: TextStyle(fontSize: 15, color: Colors.white)),
          SizedBox(height: 6),
          Text('The mode decides how the device is registered, who can use it and how attendance works.',
              style: TextStyle(fontSize: 13, height: 1.4, color: FacePointColors.supporting)),
        ],
      );
}

/// Words and pictures for each mode.
class _Copy {
  final String subtitle;
  final IconData icon;
  final List<(IconData, String)> features;
  final List<String> details;
  final String? badge;
  const _Copy(this.subtitle, this.icon, this.features, this.details, [this.badge]);

  static _Copy of(DeviceMode mode) => switch (mode) {
        DeviceMode.factoryKiosk => const _Copy(
            'A shared attendance terminal used by multiple employees at a factory entrance.',
            Icons.factory_outlined,
            [
              (Icons.groups_outlined, 'Multiple employees'),
              (Icons.face_outlined, 'Shared face attendance terminal'),
              (Icons.door_front_door_outlined, 'Factory and gate assignment'),
              (Icons.admin_panel_settings_outlined, 'Centralized device administration'),
              (Icons.wifi_off, 'Offline attendance, when configured'),
            ],
            [
              'Shared device used by multiple employees.',
              'Typically installed at the factory entrance.',
              'Needs the organization and factory to be registered.',
              'Can work offline when that is enabled.',
            ],
            'Recommended for factories',
          ),
        DeviceMode.assignedDevice => const _Copy(
            'A company-managed device assigned to a particular employee or authorized user.',
            Icons.smartphone,
            [
              (Icons.person_outline, 'Individual device assignment'),
              (Icons.apartment, 'Organization-controlled access'),
              (Icons.fingerprint, 'Registered device identity'),
              (Icons.badge_outlined, 'Employee association, where supported'),
              (Icons.security, 'Device security controls'),
            ],
            [
              'Associated with an assigned employee or authorized user.',
              'Needs its own device registration.',
              'Access is restricted by organization policy.',
              'Registration for this mode is not available yet.',
            ],
          ),
      };
}

class _ModeCard extends StatelessWidget {
  final DeviceMode mode;
  final bool selected;
  final VoidCallback onTap;
  final VoidCallback onLearnMore;
  const _ModeCard({required this.mode, required this.selected, required this.onTap, required this.onLearnMore});

  @override
  Widget build(BuildContext context) {
    final copy = _Copy.of(mode);
    final motion = reducedMotion(context) ? Duration.zero : const Duration(milliseconds: 280);
    return Semantics(
      inMutuallyExclusiveGroup: true,
      checked: selected,
      button: true,
      label: mode.label,
      child: AnimatedScale(
        scale: selected ? 1 : 0.98,
        duration: motion,
        child: AnimatedContainer(
          duration: motion,
          decoration: BoxDecoration(
            color: selected ? const Color(0xE6123F6B) : const Color(0xB3102C4C),
            borderRadius: BorderRadius.circular(18),
            border: Border.all(color: selected ? FacePointColors.cyan : Colors.white24, width: 2),
            boxShadow: [
              if (selected) BoxShadow(color: FacePointColors.cyan.withValues(alpha: 0.3), blurRadius: 18),
            ],
          ),
          child: Material(
            type: MaterialType.transparency,
            child: InkWell(
              borderRadius: BorderRadius.circular(18),
              onTap: onTap,
              child: Padding(
                padding: const EdgeInsets.fromLTRB(16, 16, 16, 6),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        AnimatedContainer(
                          duration: motion,
                          width: 56,
                          height: 56,
                          decoration: BoxDecoration(
                            borderRadius: BorderRadius.circular(14),
                            color: selected ? FacePointColors.blue : Colors.white12,
                          ),
                          child: Icon(copy.icon, size: 32, color: Colors.white),
                        ),
                        const SizedBox(width: 12),
                        Expanded(
                          child: Text(mode.label,
                              style: const TextStyle(fontSize: 19, fontWeight: FontWeight.w800, color: Colors.white)),
                        ),
                        AnimatedSwitcher(
                          duration: motion,
                          child: Icon(
                            selected ? Icons.check_circle : Icons.radio_button_unchecked,
                            key: ValueKey(selected),
                            color: selected ? FacePointColors.cyan : Colors.white54,
                          ),
                        ),
                      ],
                    ),
                    if (copy.badge != null)
                      Container(
                        margin: const EdgeInsets.only(top: 10),
                        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                        decoration: BoxDecoration(
                          color: const Color(0x3316C7E8),
                          borderRadius: BorderRadius.circular(20),
                        ),
                        child: Text(copy.badge!,
                            style: const TextStyle(
                                fontSize: 11, fontWeight: FontWeight.w700, color: FacePointColors.cyan)),
                      ),
                    const SizedBox(height: 10),
                    Text(copy.subtitle,
                        style: TextStyle(
                            fontSize: 13, height: 1.4, color: selected ? Colors.white : FacePointColors.supporting)),
                    const SizedBox(height: 10),
                    for (final (icon, label) in copy.features)
                      Padding(
                        padding: const EdgeInsets.only(bottom: 6),
                        child: Row(
                          children: [
                            Icon(icon, size: 17, color: FacePointColors.cyan),
                            const SizedBox(width: 10),
                            Expanded(
                              child: Text(label, style: const TextStyle(fontSize: 13, color: Colors.white)),
                            ),
                          ],
                        ),
                      ),
                    Align(
                      alignment: Alignment.centerRight,
                      child: TextButton(
                        key: Key('learn-${mode.value}'),
                        onPressed: onLearnMore,
                        style: TextButton.styleFrom(foregroundColor: FacePointColors.cyan),
                        child: const Text('Learn more'),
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
}
