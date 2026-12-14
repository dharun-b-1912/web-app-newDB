import 'package:flutter/material.dart';

import '../core/models/terminal_models.dart';
import '../core/services/terminal_controller.dart';
import 'theme.dart';
import 'tools_screen.dart';

/// Routes `/verify-device` and, until screen 03 is built, `/device-registration`:
/// a provisioned terminal enters its key here.
class VerifyDeviceScreen extends StatelessWidget {
  final TerminalController ctrl;
  final bool preview;
  final String title;

  /// Registration needs the mode chosen on screen 02; verifying does not.
  final bool requiresMode;
  final DeviceMode? mode;

  const VerifyDeviceScreen({
    super.key,
    required this.ctrl,
    required this.preview,
    this.title = 'Verify Device',
    this.requiresMode = false,
    this.mode,
  });

  @override
  Widget build(BuildContext context) {
    final blocked = !requiresMode
        ? null
        : switch (mode) {
            null => 'Choose a device mode first.',
            DeviceMode.assignedDevice => 'Registration for assigned devices is not available yet.',
            DeviceMode.factoryKiosk => null,
          };
    return Scaffold(
      appBar: AppBar(title: Text(title)),
      body: ListenableBuilder(
        listenable: ctrl,
        builder: (context, _) => ListView(
          padding: const EdgeInsets.all(24),
          children: [
            if (mode != null) ...[
              Text('Mode: ${mode!.label}', style: const TextStyle(fontWeight: FontWeight.w700)),
              const SizedBox(height: 12),
            ],
            if (blocked != null) ...[
              Text(blocked),
              const SizedBox(height: 16),
              FilledButton(
                onPressed: () => Navigator.of(context).maybePop(),
                child: const Text('Back'),
              ),
            ] else ...[
              const Text('Enter the terminal key printed when this device was provisioned.'),
              const SizedBox(height: 16),
              if (preview) ...[
                const Text('Preview: no key is checked or saved.',
                    style: TextStyle(color: FacePointColors.textMuted)),
                const SizedBox(height: 16),
                FilledButton(
                  onPressed: () => Navigator.of(context).pop(true),
                  child: const Text('Continue to kiosk preview'),
                ),
              ] else
                KeyEntry(ctrl: ctrl),
              if (!preview && !ctrl.needsKey) ...[
                Text(ctrl.rosterProblem ?? 'Terminal key accepted.'),
                const SizedBox(height: 12),
                FilledButton(
                  onPressed: () => Navigator.of(context).popUntil((route) => route.isFirst),
                  child: const Text('Continue'),
                ),
              ],
            ],
          ],
        ),
      ),
    );
  }
}
