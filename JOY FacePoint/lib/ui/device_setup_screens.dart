import 'package:flutter/material.dart';

import '../core/services/terminal_controller.dart';
import 'theme.dart';
import 'tools_screen.dart';

/// Route `/device-mode-selection`: holds screen 02's place until it is built.
class DeviceModeScreen extends StatelessWidget {
  final bool preview;
  const DeviceModeScreen({super.key, required this.preview});

  @override
  Widget build(BuildContext context) => Scaffold(
        appBar: AppBar(title: const Text('Choose Device Mode')),
        body: ListView(
          padding: const EdgeInsets.all(24),
          children: [
            const Icon(Icons.construction, size: 56, color: FacePointColors.textMuted),
            const SizedBox(height: 16),
            const Text(
              'Choosing between a factory kiosk and an assigned device is not available yet.',
              textAlign: TextAlign.center,
            ),
            const SizedBox(height: 24),
            if (preview)
              FilledButton(
                onPressed: () => Navigator.of(context).pop(true),
                child: const Text('Continue to kiosk preview'),
              )
            else
              FilledButton(
                onPressed: () => Navigator.of(context).pushNamed('/verify-device'),
                child: const Text('Enter a terminal key'),
              ),
          ],
        ),
      );
}

/// Route `/verify-device`: an already provisioned terminal enters its key here.
class VerifyDeviceScreen extends StatelessWidget {
  final TerminalController ctrl;
  final bool preview;
  const VerifyDeviceScreen({super.key, required this.ctrl, required this.preview});

  @override
  Widget build(BuildContext context) => Scaffold(
        appBar: AppBar(title: const Text('Verify Device')),
        body: ListenableBuilder(
          listenable: ctrl,
          builder: (context, _) => ListView(
            padding: const EdgeInsets.all(24),
            children: [
              const Text('Enter the terminal key printed when this device was provisioned.'),
              const SizedBox(height: 16),
              if (preview)
                const Text('Preview: no key is checked or saved.',
                    style: TextStyle(color: FacePointColors.textMuted))
              else
                KeyEntry(ctrl: ctrl),
              if (!ctrl.needsKey) ...[
                Text(ctrl.rosterProblem ?? 'Terminal key accepted.'),
                const SizedBox(height: 12),
                FilledButton(
                  onPressed: () => Navigator.of(context).popUntil((route) => route.isFirst),
                  child: const Text('Continue'),
                ),
              ],
            ],
          ),
        ),
      );
}
