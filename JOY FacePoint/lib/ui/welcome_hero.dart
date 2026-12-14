import 'package:flutter/material.dart';

import 'brand.dart';
import 'motion.dart';
import 'theme.dart';

/// Decorative wall terminal with a moving scan line. It never opens the camera.
// shortcut: drawn artwork; replace with a licensed product photo when one exists.
class WelcomeHero extends StatelessWidget {
  final double height;
  const WelcomeHero({super.key, this.height = 250});

  @override
  Widget build(BuildContext context) => ExcludeSemantics(
        child: SizedBox(
          height: height,
          child: FittedBox(
            child: SizedBox(
              width: 220,
              height: 260,
              child: ScanGlow(builder: (context, t) => CustomPaint(painter: _TerminalPainter(t))),
            ),
          ),
        ),
      );
}

class _TerminalPainter extends CustomPainter {
  final double t;
  const _TerminalPainter(this.t);

  @override
  void paint(Canvas canvas, Size size) {
    // Pool of light on the floor.
    canvas.drawOval(
      const Rect.fromLTWH(30, 232, 170, 26),
      Paint()
        ..color = FacePointColors.cyan.withValues(alpha: 0.22 + 0.12 * t)
        ..maskFilter = const MaskFilter.blur(BlurStyle.normal, 12),
    );

    // Post and foot.
    final metal = Paint()
      ..shader = const LinearGradient(colors: [Color(0xFF5C6F8C), Color(0xFFD5DEEC), Color(0xFF4A5B75)])
          .createShader(const Rect.fromLTWH(98, 182, 30, 62));
    canvas.drawRect(const Rect.fromLTWH(101, 182, 24, 58), metal);
    canvas.drawRRect(RRect.fromLTRBR(66, 236, 160, 248, const Radius.circular(6)), metal);

    Path quad(List<Offset> p) => Path()..addPolygon(p, true);
    Paint fill(List<Color> colors) => Paint()
      ..shader = LinearGradient(begin: Alignment.topLeft, end: Alignment.bottomRight, colors: colors)
          .createShader(const Rect.fromLTWH(48, 8, 130, 180));

    // Glow, side thickness, then the front face, turned a little to the left.
    final front = quad(const [Offset(52, 8), Offset(166, 22), Offset(166, 182), Offset(52, 194)]);
    canvas.drawPath(
      front,
      Paint()
        ..color = FacePointColors.cyan.withValues(alpha: 0.25 + 0.3 * t)
        ..maskFilter = MaskFilter.blur(BlurStyle.normal, 16 + 12 * t),
    );
    canvas.drawPath(
      quad(const [Offset(166, 22), Offset(178, 28), Offset(178, 176), Offset(166, 182)]),
      fill(const [Color(0xFF5B6C86), Color(0xFF2E3D55)]),
    );
    canvas.drawPath(front, fill(const [Color(0xFFF2F6FC), Color(0xFF9DAEC8)]));
    canvas.drawPath(
      quad(const [Offset(60, 19), Offset(158, 31), Offset(158, 173), Offset(60, 183)]),
      fill(const [Color(0xFF0C3157), Color(0xFF04101F)]),
    );

    // Camera lens and status light.
    canvas.drawCircle(const Offset(109, 34), 5, Paint()..color = const Color(0xFF0A1A2E));
    canvas.drawCircle(const Offset(109, 34), 2.2, Paint()..color = const Color(0xFF3AA0FF));
    canvas.drawCircle(
        const Offset(146, 40), 2.6, Paint()..color = FacePointColors.success.withValues(alpha: 0.5 + 0.5 * t));

    // Face inside brackets.
    canvas.save();
    canvas.translate(76, 62);
    const BracketPainter(FacePointColors.cyan, stroke: 4).paint(canvas, const Size(66, 70));
    final face = Paint()
      ..style = PaintingStyle.stroke
      ..strokeWidth = 1.6
      ..color = const Color(0xCC7FE7FF);
    canvas.drawOval(const Rect.fromLTWH(19, 12, 28, 36), face);
    canvas.drawArc(const Rect.fromLTWH(8, 48, 50, 34), 3.14, 3.14, false, face);
    canvas.restore();

    // Scan line.
    final y = 58 + 80 * t;
    canvas.drawRect(
      Rect.fromLTWH(66, y - 9, 86, 18),
      Paint()
        ..shader = const LinearGradient(
          begin: Alignment.topCenter,
          end: Alignment.bottomCenter,
          colors: [Color(0x0016C7E8), Color(0x8816C7E8), Color(0x0016C7E8)],
        ).createShader(Rect.fromLTWH(66, y - 9, 86, 18)),
    );
    canvas.drawLine(Offset(66, y), Offset(152, y), Paint()..color = const Color(0xFF8EF0FF)..strokeWidth = 1.6);

    // Reading bars under the frame.
    for (var i = 0; i < 5; i++) {
      final h = 3 + 7 * ((t + i * 0.23) % 1);
      canvas.drawRect(Rect.fromLTWH(94 + i * 7, 158 - h, 4, h), Paint()..color = const Color(0x9916C7E8));
    }
  }

  @override
  bool shouldRepaint(_TerminalPainter old) => old.t != t;
}
