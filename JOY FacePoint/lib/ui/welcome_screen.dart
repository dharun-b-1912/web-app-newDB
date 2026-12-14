import 'package:flutter/material.dart';

import 'brand.dart';
import 'motion.dart';
import 'theme.dart';

/// Screen 01: brand introduction and setup entry on a device that has no terminal key.
class WelcomeScreen extends StatelessWidget {
  /// Null while the device is still being checked.
  final VoidCallback? onGetStarted;
  final bool preview;
  const WelcomeScreen({super.key, required this.onGetStarted, this.preview = false});

  static const _features = [
    (Icons.person, 'Face Attendance'),
    (Icons.wifi, 'Offline Ready'),
    (Icons.schedule, 'Shift & OT Aware'),
    (Icons.lock_outline, 'Secure & Connected'),
  ];

  @override
  Widget build(BuildContext context) => Scaffold(
        backgroundColor: FacePointColors.navy,
        body: FactoryBackdrop(
          child: SafeArea(
            child: Center(
              child: ConstrainedBox(
                constraints: const BoxConstraints(maxWidth: 480),
                child: LayoutBuilder(
                  builder: (context, box) => SingleChildScrollView(
                    padding: const EdgeInsets.all(22),
                    child: ConstrainedBox(
                      constraints: BoxConstraints(minHeight: box.maxHeight - 44),
                      child: Column(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          Entrance(index: 0, child: _brand()),
                          const Padding(padding: EdgeInsets.symmetric(vertical: 18), child: _TerminalArt()),
                          Column(
                            children: [
                              for (var i = 0; i < _features.length; i++)
                                Entrance(index: i + 1, child: _feature(_features[i])),
                              const SizedBox(height: 18),
                              AnimatedSwitcher(
                                duration: reducedMotion(context) ? Duration.zero : const Duration(milliseconds: 250),
                                child: _action(),
                              ),
                              if (preview)
                                const Padding(
                                  padding: EdgeInsets.only(top: 8),
                                  child: Text('Preview: sample data',
                                      style: TextStyle(fontSize: 11, color: FacePointColors.warning)),
                                ),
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

  Widget _brand() => const Column(
        children: [
          Row(
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              FaceMark(size: 58, color: FacePointColors.cyan),
              SizedBox(width: 14),
              Flexible(
                child: Text('JOY\nFacePoint',
                    style: TextStyle(fontSize: 30, height: 1.05, fontWeight: FontWeight.w800, color: Colors.white)),
              ),
            ],
          ),
          SizedBox(height: 12),
          Text('Factory Attendance Terminal', style: TextStyle(fontSize: 16, color: Colors.white70)),
        ],
      );

  Widget _feature((IconData, String) feature) => Padding(
        padding: const EdgeInsets.symmetric(vertical: 5),
        child: Row(
          children: [
            CircleAvatar(
              radius: 17,
              backgroundColor: Colors.white12,
              child: Icon(feature.$1, size: 20, color: Colors.white),
            ),
            const SizedBox(width: 14),
            Expanded(child: Text(feature.$2, style: const TextStyle(fontSize: 15, color: Colors.white))),
          ],
        ),
      );

  Widget _action() => onGetStarted == null
      ? const SizedBox(
          key: ValueKey('checking'),
          height: 56,
          child: Center(child: Text('Checking this device...', style: TextStyle(color: Colors.white70))),
        )
      : FilledButton(
          key: const ValueKey('start'),
          onPressed: onGetStarted,
          child: const Row(
            mainAxisAlignment: MainAxisAlignment.center,
            children: [Text('Get Started'), SizedBox(width: 10), Icon(Icons.arrow_forward)],
          ),
        );
}

/// The wall terminal on its post, with a breathing scan screen.
class _TerminalArt extends StatelessWidget {
  const _TerminalArt();

  @override
  Widget build(BuildContext context) => ExcludeSemantics(
        child: ScanGlow(
          builder: (context, t) => Column(
            children: [
              Transform(
                alignment: Alignment.center,
                transform: Matrix4.identity()
                  ..setEntry(3, 2, 0.0016)
                  ..rotateY(-0.28),
                child: Container(
                  width: 128,
                  height: 170,
                  padding: const EdgeInsets.all(8),
                  decoration: BoxDecoration(
                    color: const Color(0xFFDDE6F2),
                    borderRadius: BorderRadius.circular(18),
                    boxShadow: [
                      BoxShadow(
                        color: FacePointColors.cyan.withValues(alpha: 0.2 + 0.3 * t),
                        blurRadius: 24 + 18 * t,
                      ),
                    ],
                  ),
                  child: Container(
                    alignment: Alignment.center,
                    decoration: BoxDecoration(
                      color: const Color(0xFF07213F),
                      borderRadius: BorderRadius.circular(12),
                    ),
                    child: FaceMark(size: 62 + 6 * t, color: FacePointColors.cyan),
                  ),
                ),
              ),
              Container(width: 18, height: 44, color: const Color(0xFF9FB0C7)),
              Container(
                width: 84,
                height: 8,
                decoration: BoxDecoration(color: const Color(0xFF9FB0C7), borderRadius: BorderRadius.circular(4)),
              ),
            ],
          ),
        ),
      );
}
