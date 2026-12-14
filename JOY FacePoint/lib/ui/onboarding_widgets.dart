// Shared by the device setup screens (02 onwards).
import 'package:flutter/material.dart';

import 'brand.dart';
import 'motion.dart';
import 'theme.dart';

/// Back, brand and an animated "Step n of 4" bar.
class OnboardingHeader extends StatelessWidget {
  final int step;
  static const steps = 4;
  const OnboardingHeader({super.key, required this.step});

  @override
  Widget build(BuildContext context) => Column(
        children: [
          Row(
            children: [
              IconButton(
                onPressed: () => Navigator.of(context).maybePop(),
                tooltip: 'Back',
                icon: const Icon(Icons.arrow_back, color: Colors.white),
              ),
              const SizedBox(width: 4),
              const Expanded(
                child: FittedBox(
                  fit: BoxFit.scaleDown,
                  child: Row(
                    children: [
                      FaceMark(size: 24, color: FacePointColors.cyan),
                      SizedBox(width: 8),
                      Text('JOY FacePoint',
                          style: TextStyle(fontSize: 17, fontWeight: FontWeight.w800, color: Colors.white)),
                    ],
                  ),
                ),
              ),
              const SizedBox(width: 52),
            ],
          ),
          Padding(
            padding: const EdgeInsets.fromLTRB(20, 4, 20, 0),
            child: Row(
              children: [
                Expanded(
                  child: TweenAnimationBuilder<double>(
                    tween: Tween(begin: (reducedMotion(context) ? step : step - 1) / steps, end: step / steps),
                    duration: const Duration(milliseconds: 600),
                    curve: Curves.easeOutCubic,
                    builder: (context, value, _) => LinearProgressIndicator(
                      value: value,
                      minHeight: 6,
                      borderRadius: BorderRadius.circular(3),
                      color: FacePointColors.cyan,
                      backgroundColor: Colors.white12,
                    ),
                  ),
                ),
                const SizedBox(width: 12),
                Text('Step $step of $steps', style: const TextStyle(fontSize: 12, color: FacePointColors.supporting)),
              ],
            ),
          ),
        ],
      );
}

/// Primary onboarding action; muted until [onPressed] is set.
class ContinueButton extends StatelessWidget {
  final VoidCallback? onPressed;
  const ContinueButton({super.key, required this.onPressed});

  @override
  Widget build(BuildContext context) {
    final button = FilledButton(
      onPressed: onPressed,
      style: FilledButton.styleFrom(
        disabledBackgroundColor: Colors.white12,
        disabledForegroundColor: Colors.white38,
      ),
      child: Row(
        mainAxisAlignment: MainAxisAlignment.center,
        children: [
          const Text('Continue'),
          const SizedBox(width: 10),
          AnimatedSlide(
            offset: Offset(onPressed == null ? -0.25 : 0, 0),
            duration: reducedMotion(context) ? Duration.zero : const Duration(milliseconds: 300),
            child: const Icon(Icons.arrow_forward),
          ),
        ],
      ),
    );
    return onPressed == null ? button : PressScale(child: button);
  }
}
