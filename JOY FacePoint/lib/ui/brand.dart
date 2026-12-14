import 'package:flutter/material.dart';

import 'theme.dart';

/// Corner brackets, used by the logo, the scan tile and the camera frame.
class BracketPainter extends CustomPainter {
  final Color color;
  final double stroke;
  const BracketPainter(this.color, {this.stroke = 5});

  @override
  void paint(Canvas canvas, Size size) {
    final paint = Paint()
      ..color = color
      ..style = PaintingStyle.stroke
      ..strokeCap = StrokeCap.round
      ..strokeWidth = stroke;
    final arm = size.shortestSide * 0.26;
    final r = arm * 0.45;
    for (final (x, sx) in [(0.0, 1.0), (size.width, -1.0)]) {
      for (final (y, sy) in [(0.0, 1.0), (size.height, -1.0)]) {
        canvas.drawPath(
          Path()
            ..moveTo(x + sx * arm, y)
            ..lineTo(x + sx * r, y)
            ..quadraticBezierTo(x, y, x, y + sy * r)
            ..lineTo(x, y + sy * arm),
          paint,
        );
      }
    }
  }

  @override
  bool shouldRepaint(BracketPainter old) => old.color != color || old.stroke != stroke;
}

/// A face inside scan brackets.
class FaceMark extends StatelessWidget {
  final double size;
  final Color color;
  const FaceMark({super.key, required this.size, this.color = Colors.white});

  @override
  Widget build(BuildContext context) => SizedBox.square(
        dimension: size,
        child: CustomPaint(
          painter: BracketPainter(color, stroke: size * 0.075),
          child: Icon(Icons.person, size: size * 0.66, color: color),
        ),
      );
}

/// Navy factory hall drawn in code: roof trusses, windows, lamps and floor lines.
// shortcut: illustration, not a photo; swap in a licensed factory photo when there is one.
class FactoryBackdrop extends StatelessWidget {
  final Widget child;
  final bool lamps;
  const FactoryBackdrop({super.key, required this.child, this.lamps = true});

  @override
  Widget build(BuildContext context) => CustomPaint(painter: _FactoryPainter(lamps), child: child);
}

class _FactoryPainter extends CustomPainter {
  final bool lamps;
  const _FactoryPainter(this.lamps);

  @override
  void paint(Canvas canvas, Size size) {
    final w = size.width, h = size.height;
    canvas.drawRect(
      Offset.zero & size,
      Paint()
        ..shader = const LinearGradient(
          begin: Alignment.topCenter,
          end: Alignment.bottomCenter,
          colors: [FacePointColors.navy, Color(0xFF17406B), FacePointColors.navy],
          stops: [0, 0.45, 1],
        ).createShader(Offset.zero & size),
    );

    final beam = Paint()
      ..color = const Color(0x3362A8E8)
      ..strokeWidth = 2;
    final roof = h * 0.2, eave = h * 0.3;
    canvas.drawLine(Offset(0, roof), Offset(w, roof), beam);
    canvas.drawLine(Offset(0, eave), Offset(w, eave), beam);
    for (var x = 0.0; x < w; x += 46) {
      canvas.drawLine(Offset(x, eave), Offset(x + 23, roof), beam);
      canvas.drawLine(Offset(x + 23, roof), Offset(x + 46, eave), beam);
    }

    final glass = Paint()..color = const Color(0x2290CDF4);
    for (var x = 14.0; x < w; x += 64) {
      canvas.drawRect(Rect.fromLTWH(x, h * 0.33, 40, h * 0.1), glass);
      canvas.drawLine(Offset(x - 12, eave), Offset(x - 12, h * 0.68), beam);
    }

    for (var x = w * 0.14; lamps && x < w; x += w * 0.24) {
      final lamp = Offset(x, roof + 8);
      canvas.drawCircle(
        lamp,
        34,
        Paint()
          ..color = const Color(0x55FFD58A)
          ..maskFilter = const MaskFilter.blur(BlurStyle.normal, 18),
      );
      canvas.drawCircle(lamp, 3, Paint()..color = const Color(0xFFFFE3A8));
    }

    for (var i = -3; i <= 3; i++) {
      canvas.drawLine(Offset(w / 2 + i * w * 0.07, h * 0.68), Offset(w / 2 + i * w * 0.34, h), beam);
    }
    // Darken so white text stays readable over the drawing.
    canvas.drawRect(Offset.zero & size, Paint()..color = const Color(0x66071B33));
  }

  @override
  bool shouldRepaint(_FactoryPainter old) => false;
}
