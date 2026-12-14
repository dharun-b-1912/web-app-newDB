import 'package:flutter/material.dart';

import '../core/services/enrollment_service.dart';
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

/// Route `/enrollment-review`, screen 14, not built yet.
class EnrollmentReviewScreen extends StatelessWidget {
  final StaffMember member;
  final VoidCallback onDone;
  const EnrollmentReviewScreen({super.key, required this.member, required this.onDone});

  @override
  Widget build(BuildContext context) => Scaffold(
        appBar: AppBar(title: const Text('Enrollment Review')),
        body: ListView(
          padding: const EdgeInsets.all(24),
          children: [
            Text('${member.name} (${member.code})', style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w700)),
            const SizedBox(height: 12),
            const Text('Review and submission are not built yet. Nothing has been enrolled. '
                'Enroll from the kiosk tools for now.'),
            const SizedBox(height: 16),
            FilledButton(onPressed: () => Navigator.of(context).pop(), child: const Text('Back to captures')),
            TextButton(onPressed: onDone, child: const Text('Go to kiosk')),
          ],
        ),
      );
}
