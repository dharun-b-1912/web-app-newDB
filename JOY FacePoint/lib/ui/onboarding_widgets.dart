// Shared by the device setup screens (02 onwards).
import 'package:flutter/material.dart';

import 'brand.dart';
import 'motion.dart';
import 'theme.dart';

/// Back, brand and an animated "Step n of 4" bar.
class OnboardingHeader extends StatelessWidget {
  /// Null once registration steps are done: no bar.
  final int? step;
  final String? label;

  /// Off once going back could repeat something.
  final bool back;
  static const steps = 4;
  const OnboardingHeader({super.key, this.step, this.label, this.back = true});

  @override
  Widget build(BuildContext context) => Column(
    children: [
      Row(
        children: [
          if (back)
            IconButton(
              onPressed: () => Navigator.of(context).maybePop(),
              tooltip: 'Back',
              icon: const Icon(Icons.arrow_back, color: Colors.white),
            )
          else
            const SizedBox(width: 48, height: 48),
          const SizedBox(width: 4),
          const Expanded(
            child: FittedBox(
              fit: BoxFit.scaleDown,
              child: Row(
                children: [
                  FaceMark(size: 24, color: FacePointColors.aiCyan),
                  SizedBox(width: 8),
                  Text(
                    'JOY FacePoint',
                    style: TextStyle(fontSize: 17, fontWeight: FontWeight.w800, color: Colors.white),
                  ),
                ],
              ),
            ),
          ),
          const SizedBox(width: 52),
        ],
      ),
      if (label != null)
        Text(
          label!,
          style: const TextStyle(
            fontSize: 11,
            letterSpacing: 2,
            fontWeight: FontWeight.w700,
            color: FacePointColors.aiCyan,
          ),
        ),
      if (step case final step?)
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
                    color: FacePointColors.aiCyan,
                    backgroundColor: Colors.white12,
                  ),
                ),
              ),
              const SizedBox(width: 12),
              Text('Step $step of $steps', style: const TextStyle(fontSize: 12, color: FacePointColors.darkSecondaryText)),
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

class SetupCard extends StatelessWidget {
  final IconData icon;
  final String title;
  final List<Widget> children;
  const SetupCard({super.key, required this.icon, required this.title, required this.children});

  @override
  Widget build(BuildContext context) => Card(
    margin: const EdgeInsets.only(bottom: 12),
    color: Colors.white,
    elevation: 1,
    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(18)),
    child: Padding(
      padding: const EdgeInsets.all(16),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              Icon(icon, size: 20, color: FacePointColors.deepEmerald),
              const SizedBox(width: 10),
              Expanded(
                child: Text(
                  title,
                  style: const TextStyle(fontWeight: FontWeight.w800, color: FacePointColors.lightPrimaryText),
                ),
              ),
            ],
          ),
          if (children.isNotEmpty) const SizedBox(height: 10),
          ...children,
        ],
      ),
    ),
  );
}

class SetupRow extends StatelessWidget {
  final String label;
  final String? value;
  const SetupRow(this.label, this.value, {super.key});

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.symmetric(vertical: 4),
    child: Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Expanded(
          child: Text(label, style: const TextStyle(color: FacePointColors.lightSecondaryText, fontSize: 13)),
        ),
        const SizedBox(width: 10),
        Expanded(
          child: Text(
            (value ?? '').isEmpty ? 'Not available' : value!,
            textAlign: TextAlign.right,
            style: const TextStyle(color: FacePointColors.lightPrimaryText, fontSize: 13, fontWeight: FontWeight.w600),
          ),
        ),
      ],
    ),
  );
}

class SetupHint extends StatelessWidget {
  final String text;
  const SetupHint(this.text, {super.key});

  @override
  Widget build(BuildContext context) =>
      Text(text, style: const TextStyle(color: FacePointColors.lightSecondaryText, fontSize: 12.5, height: 1.4));
}

class SetupNote extends StatelessWidget {
  final String text;
  final Color color;
  const SetupNote(this.text, this.color, {super.key});

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.only(bottom: 10),
    child: Semantics(
      liveRegion: true,
      child: Text(
        text,
        textAlign: TextAlign.center,
        style: TextStyle(color: Color.alphaBlend(color.withValues(alpha: 0.6), Colors.black)),
      ),
    ),
  );
}

/// Navy header with back and progress over a light, scrolling page. [step] null hides the bar.
class SetupScaffold extends StatelessWidget {
  final int? step;
  final String title;
  final String subtitle;
  final List<Widget> children;

  /// False once there is nothing to go back to.
  final bool back;
  const SetupScaffold({
    super.key,
    this.step,
    this.back = true,
    required this.title,
    required this.subtitle,
    required this.children,
  });

  @override
  Widget build(BuildContext context) => Scaffold(
    backgroundColor: FacePointColors.lightBackground,
    body: Column(
      children: [
        Container(
          width: double.infinity,
          padding: const EdgeInsets.only(bottom: 14),
          color: FacePointColors.darkBackground,
          child: SafeArea(
            bottom: false,
            child: OnboardingHeader(step: step, back: back),
          ),
        ),
        Expanded(
          child: SafeArea(
            top: false,
            child: Center(
              child: ConstrainedBox(
                constraints: const BoxConstraints(maxWidth: 560),
                child: SingleChildScrollView(
                  padding: const EdgeInsets.all(16),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      Text(
                        title,
                        style: const TextStyle(fontSize: 24, fontWeight: FontWeight.w800, color: FacePointColors.lightPrimaryText),
                      ),
                      const SizedBox(height: 4),
                      Text(subtitle, style: const TextStyle(color: FacePointColors.lightSecondaryText)),
                      const SizedBox(height: 14),
                      ...children,
                    ],
                  ),
                ),
              ),
            ),
          ),
        ),
      ],
    ),
  );
}

enum CheckState {
  completed('Completed', Icons.check_circle, FacePointColors.success),
  verified('Verified', Icons.check_circle, FacePointColors.success),
  pending('Pending', Icons.radio_button_unchecked, FacePointColors.lightSecondaryText),
  failed('Failed', Icons.cancel, FacePointColors.error),
  attention('Requires attention', Icons.warning_amber, FacePointColors.warning),
  notApplicable('Not applicable', Icons.remove_circle_outline, FacePointColors.lightSecondaryText);

  final String label;
  final IconData icon;
  final Color color;
  const CheckState(this.label, this.icon, this.color);
}

class CheckRow extends StatelessWidget {
  final String label;
  final CheckState state;

  /// Replaces the state's own wording.
  final String? note;
  const CheckRow(this.label, this.state, {super.key, this.note});

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.symmetric(vertical: 4),
    child: MergeSemantics(
      child: Row(
        children: [
          Icon(state.icon, size: 18, color: state.color),
          const SizedBox(width: 8),
          Expanded(child: Text(label, style: const TextStyle(fontSize: 13))),
          Flexible(
            child: Text(
              note ?? state.label,
              textAlign: TextAlign.right,
              style: const TextStyle(fontSize: 12.5, color: FacePointColors.lightSecondaryText),
            ),
          ),
        ],
      ),
    ),
  );
}

/// Where the administrator is in enrolling one person. [current] counts from 1.
class EnrollmentStages extends StatelessWidget {
  final int current;
  const EnrollmentStages({super.key, required this.current});

  static const _names = [
    'Employee selection',
    'Identity verification',
    'Enrollment preparation',
    'Face capture',
    'Enrollment review',
  ];

  @override
  Widget build(BuildContext context) => SetupCard(
    icon: Icons.timeline,
    title: 'Enrollment steps',
    children: [
      for (final (i, name) in _names.indexed)
        CheckRow(
          '${i + 1}. $name',
          i + 1 < current ? CheckState.completed : CheckState.pending,
          note: i + 1 == current ? 'Current' : null,
        ),
    ],
  );
}
