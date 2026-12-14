import 'package:flutter/material.dart';

import '../core/services/terminal_controller.dart';
import 'theme.dart';
import 'tools_screen.dart';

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
                const Text('Preview: no key is checked or saved.', style: TextStyle(color: FacePointColors.textMuted))
              else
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
          ),
        ),
      );
}

/// Route `/shift-policy-setup`, screen 07, not built yet.
class ShiftPolicyScreen extends StatelessWidget {
  final bool preview;
  final VoidCallback onDone;
  const ShiftPolicyScreen({super.key, required this.preview, required this.onDone});

  @override
  Widget build(BuildContext context) => Scaffold(
        appBar: AppBar(title: const Text('Shift & Policy Setup')),
        body: ListView(
          padding: const EdgeInsets.all(24),
          children: [
            const Text('Shift and policy setup is not built yet. The device is registered and can be used.'),
            const SizedBox(height: 16),
            FilledButton(onPressed: onDone, child: Text(preview ? 'Continue to kiosk preview' : 'Go to kiosk')),
          ],
        ),
      );
}
