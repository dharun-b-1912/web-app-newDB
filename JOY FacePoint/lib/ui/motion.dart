// The one place for JOY FacePoint motion. Everything here honours reduced motion.
import 'package:flutter/material.dart';

bool reducedMotion(BuildContext context) => MediaQuery.disableAnimationsOf(context);

/// Forward: slide in from the right with a fade (300 ms). Back runs it in reverse (250 ms).
class FacePointTransitions extends PageTransitionsBuilder {
  const FacePointTransitions();

  @override
  Duration get transitionDuration => const Duration(milliseconds: 300);

  @override
  Duration get reverseTransitionDuration => const Duration(milliseconds: 250);

  @override
  Widget buildTransitions<T>(PageRoute<T> route, BuildContext context, Animation<double> animation,
      Animation<double> secondaryAnimation, Widget child) {
    if (reducedMotion(context)) return child;
    final curved = CurvedAnimation(parent: animation, curve: Curves.easeOutCubic, reverseCurve: Curves.easeInCubic);
    return SlideTransition(
      position: Tween(begin: const Offset(0.22, 0), end: Offset.zero).animate(curved),
      child: FadeTransition(opacity: curved, child: child),
    );
  }
}

/// Fades and lifts a card into place, later for a higher [index].
class Entrance extends StatelessWidget {
  final int index;
  final Widget child;
  const Entrance({super.key, required this.index, required this.child});

  @override
  Widget build(BuildContext context) {
    if (reducedMotion(context)) return child;
    final total = 300 + index * 70;
    return TweenAnimationBuilder<double>(
      tween: Tween(begin: 0, end: 1),
      duration: Duration(milliseconds: total),
      curve: Interval(index * 70 / total, 1, curve: Curves.easeOut),
      child: child,
      builder: (context, t, child) => Opacity(
        opacity: t,
        child: Transform.translate(offset: Offset(0, 14 * (1 - t)), child: child),
      ),
    );
  }
}

/// Slow breathing value (0 to 1 and back) for idle scan frames.
class ScanGlow extends StatefulWidget {
  final Widget Function(BuildContext context, double t) builder;
  const ScanGlow({super.key, required this.builder});

  @override
  State<ScanGlow> createState() => _ScanGlowState();
}

class _ScanGlowState extends State<ScanGlow> with SingleTickerProviderStateMixin {
  late final _controller = AnimationController(vsync: this, duration: const Duration(milliseconds: 1800));

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (reducedMotion(context)) {
      _controller.stop();
      _controller.value = 0.5;
    } else if (!_controller.isAnimating) {
      _controller.repeat(reverse: true);
    }
  }

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) =>
      AnimatedBuilder(animation: _controller, builder: (context, _) => widget.builder(context, _controller.value));
}

/// Result badge that pops in; a success also draws its check mark (600 ms).
class ResultBadge extends StatelessWidget {
  final Color color;
  final IconData icon;
  final bool drawCheck;
  const ResultBadge({super.key, required this.color, required this.icon, this.drawCheck = false});

  @override
  Widget build(BuildContext context) => TweenAnimationBuilder<double>(
        tween: Tween(begin: reducedMotion(context) ? 1 : 0, end: 1),
        duration: const Duration(milliseconds: 600),
        builder: (context, t, _) => Transform.scale(
          scale: 0.6 + 0.4 * Curves.easeOutBack.transform(t),
          child: Container(
            width: 76,
            height: 76,
            decoration: BoxDecoration(
              shape: BoxShape.circle,
              color: color,
              boxShadow: [BoxShadow(color: color.withValues(alpha: 0.35), blurRadius: 8 + 22 * t, spreadRadius: 8 * t)],
            ),
            child: drawCheck
                ? CustomPaint(painter: _CheckPainter(t))
                : Icon(icon, size: 44, color: Colors.white),
          ),
        ),
      );
}

class _CheckPainter extends CustomPainter {
  final double t;
  const _CheckPainter(this.t);

  @override
  void paint(Canvas canvas, Size size) {
    final path = Path()
      ..moveTo(size.width * 0.28, size.height * 0.52)
      ..lineTo(size.width * 0.44, size.height * 0.67)
      ..lineTo(size.width * 0.74, size.height * 0.36);
    final metric = path.computeMetrics().first;
    canvas.drawPath(
      metric.extractPath(0, metric.length * t),
      Paint()
        ..color = Colors.white
        ..style = PaintingStyle.stroke
        ..strokeCap = StrokeCap.round
        ..strokeJoin = StrokeJoin.round
        ..strokeWidth = 6,
    );
  }

  @override
  bool shouldRepaint(_CheckPainter old) => old.t != t;
}
