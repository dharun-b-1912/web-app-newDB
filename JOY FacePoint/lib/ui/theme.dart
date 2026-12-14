import 'package:flutter/material.dart';

import 'motion.dart';

abstract final class FacePointColors {
  static const navy = Color(0xFF071B33);
  static const navy2 = Color(0xFF102C4C);
  static const blue = Color(0xFF0866E8);
  static const cyan = Color(0xFF16C7E8);
  static const success = Color(0xFF16A34A);
  static const warning = Color(0xFFF59E0B);
  static const error = Color(0xFFDC2626);
  static const background = Color(0xFFF4F7FC);
  static const text = Color(0xFF101828);
  /// Secondary text on navy.
  static const supporting = Color(0xFFB6CBE0);
  static const textMuted = Color(0xFF667085);
  static const border = Color(0xFFE5EAF2);
}

ThemeData facePointTheme() => ThemeData(
      useMaterial3: true,
      pageTransitionsTheme: PageTransitionsTheme(
        builders: {for (final platform in TargetPlatform.values) platform: const FacePointTransitions()},
      ),
      colorScheme: ColorScheme.fromSeed(seedColor: FacePointColors.blue, primary: FacePointColors.blue),
      scaffoldBackgroundColor: FacePointColors.background,
      filledButtonTheme: FilledButtonThemeData(
        style: FilledButton.styleFrom(
          minimumSize: const Size.fromHeight(56),
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
          textStyle: const TextStyle(fontFamily: 'Roboto', fontSize: 17, fontWeight: FontWeight.w700),
        ),
      ),
    );

/// "09:02 AM"
String clockText(DateTime t) {
  final hour = t.hour % 12 == 0 ? 12 : t.hour % 12;
  return '${'$hour'.padLeft(2, '0')}:${'${t.minute}'.padLeft(2, '0')} ${t.hour < 12 ? 'AM' : 'PM'}';
}

/// "Fri, 1 May 2026"
String dateText(DateTime t) {
  const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return '${days[t.weekday - 1]}, ${t.day} ${months[t.month - 1]} ${t.year}';
}
