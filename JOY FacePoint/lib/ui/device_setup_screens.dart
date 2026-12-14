import 'package:flutter/material.dart';

import '../core/services/terminal_controller.dart';
import 'theme.dart';
import 'tools_screen.dart';

/// Routes `/verify-device` and, until screen 03 is built, `/device-registration`:
/// a provisioned terminal enters its key here.
class VerifyDeviceScreen extends StatelessWidget {
  final TerminalController ctrl;
  final bool preview;
  final String title;
  const VerifyDeviceScreen({super.key, required this.ctrl, required this.preview, this.title = 'Verify Device'});

  @override
  Widget build(BuildContext context) => Scaffold(
        appBar: AppBar(title: Text(title)),
        body: ListenableBuilder(
          listenable: ctrl,
          builder: (context, _) => ListView(
            padding: const EdgeInsets.all(24),
            children: [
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
          ),
        ),
      );
}
