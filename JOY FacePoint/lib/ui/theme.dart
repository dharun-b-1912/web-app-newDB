import 'package:flutter/material.dart';

import 'motion.dart';

/// JOY FacePoint brand colours. Every colour in the app comes from this file.
abstract final class FacePointColors {
  // Brand
  static const primaryGreen = Color(0xFF16A34A);
  static const electricLime = Color(0xFFAEF000);
  static const deepEmerald = Color(0xFF087A3B);
  static const darkEmerald = Color(0xFF064E35);
  static const aiCyan = Color(0xFF16C7E8);
  static const cyanDeep = Color(0xFF087A9A);

  // Dark kiosk
  static const darkBackground = Color(0xFF031F20);
  static const darkSurface = Color(0xFF062E2B);
  static const darkElevatedSurface = Color(0xFF084B36);
  static const darkCard = Color(0xFF073B32);
  static const darkBorder = Color(0xFF17624E);
  static const darkPrimaryText = Color(0xFFF8FFFB);
  static const darkSecondaryText = Color(0xFFB5D2C6);
  static const darkMutedText = Color(0xFF83A99A);

  // Light employee and admin
  static const lightBackground = Color(0xFFF5FAF7);
  static const lightSurface = Color(0xFFFFFFFF);
  static const mintSurface = Color(0xFFE8F8EF);
  static const cyanSurface = Color(0xFFE5FAFD);
  static const lightBorder = Color(0xFFD6E8E0);
  static const lightPrimaryText = Color(0xFF10243A);
  static const lightSecondaryText = Color(0xFF64748B);
  static const lightMutedText = Color(0xFF94A3B8);

  // Meaning
  static const success = primaryGreen;
  static const warning = Color(0xFFF59E0B);
  static const error = Color(0xFFDC2626);

  /// Red text on the dark kiosk background; [error] itself is too dark for small text there.
  static const errorOnDark = Color(0xFFFF8A8A);
  static const information = Color(0xFF0866E8);
  static const scanning = aiCyan;
  static const disabled = lightMutedText;

  /// Amber is too pale to read as text on white.
  static const warningText = Color(0xFF8A4B00);
  static const disabledSurface = Color(0xFFDCE7E1);
  static const disabledText = Color(0xFF4B6056);

  /// The paper colour of the welcome artwork.
  static const artworkPaper = Color(0xFFF2FBF8);

  // See-through layers over the factory drawing and the camera.
  static const glassCard = Color(0xB3073B32);
  static const glassCardStrong = Color(0xCC073B32);
  static const glassCardFaint = Color(0x80073B32);
  static const glassElevated = Color(0x99084B36);
  static const glassSelected = Color(0xE6084B36);
  static const glassBorder = Color(0x5516C7E8);
  static const glassGlow = Color(0x8816C7E8);
  static const cyanWash = Color(0x3316C7E8);
  static const scrim = Color(0x99031F20);
  static const shade = Color(0x66031F20);
  static const softShadow = Color(0x14031F20);
  static const beam = Color(0x3316A34A);
  static const glass = Color(0x2216C7E8);
  static const lampGlow = Color(0x55AEF000);
  static const lamp = Color(0xFFE9FFB0);
}

/// Used sparingly: the scan tile, the factory backdrop and brand accents.
abstract final class FacePointGradients {
  static const brand = [FacePointColors.deepEmerald, FacePointColors.primaryGreen, FacePointColors.electricLime];
  static const scanning = [FacePointColors.darkSurface, FacePointColors.cyanDeep, FacePointColors.aiCyan];
  static const kiosk = [
    FacePointColors.darkBackground,
    FacePointColors.darkSurface,
    FacePointColors.darkElevatedSurface,
  ];
}

/// Light theme: employee and admin pages.
ThemeData facePointTheme() => _theme(Brightness.light);

/// Dark theme: everything that faces the factory floor.
ThemeData facePointDarkTheme() => _theme(Brightness.dark);

ThemeData _theme(Brightness brightness) {
  final dark = brightness == Brightness.dark;
  final surface = dark ? FacePointColors.darkSurface : FacePointColors.lightSurface;
  final text = dark ? FacePointColors.darkPrimaryText : FacePointColors.lightPrimaryText;
  final border = dark ? FacePointColors.darkBorder : FacePointColors.lightBorder;
  final accent = dark ? FacePointColors.electricLime : FacePointColors.deepEmerald;
  final focus = dark ? FacePointColors.electricLime : FacePointColors.darkEmerald;
  final disabledFill = dark ? FacePointColors.darkSurface : FacePointColors.disabledSurface;
  final disabledText = dark ? FacePointColors.darkMutedText : FacePointColors.disabledText;
  const corners = RoundedRectangleBorder(borderRadius: BorderRadius.all(Radius.circular(14)));
  const label = TextStyle(fontFamily: 'Roboto', fontSize: 17, fontWeight: FontWeight.w700);
  OutlineInputBorder field(Color color, [double width = 1]) => OutlineInputBorder(
        borderRadius: BorderRadius.circular(12),
        borderSide: BorderSide(color: color, width: width),
      );
  WidgetStateProperty<BorderSide> ring(Color? resting) => WidgetStateProperty.resolveWith(
        (states) => states.contains(WidgetState.focused)
            ? BorderSide(color: focus, width: 3, strokeAlign: BorderSide.strokeAlignOutside)
            : BorderSide(color: states.contains(WidgetState.disabled) || resting == null ? Colors.transparent : resting),
      );

  return ThemeData(
    useMaterial3: true,
    pageTransitionsTheme: PageTransitionsTheme(
      builders: {for (final platform in TargetPlatform.values) platform: const FacePointTransitions()},
    ),
    colorScheme: ColorScheme.fromSeed(
      seedColor: FacePointColors.primaryGreen,
      brightness: brightness,
      primary: accent,
      onPrimary: dark ? FacePointColors.darkBackground : Colors.white,
      secondary: dark ? FacePointColors.aiCyan : FacePointColors.cyanDeep,
      surface: surface,
      onSurface: text,
      outline: border,
      error: FacePointColors.error,
    ),
    scaffoldBackgroundColor: dark ? FacePointColors.darkBackground : FacePointColors.lightBackground,
    cardTheme: CardThemeData(
      color: dark ? FacePointColors.darkCard : FacePointColors.lightSurface,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16), side: BorderSide(color: border)),
    ),
    filledButtonTheme: FilledButtonThemeData(
      style: FilledButton.styleFrom(
        backgroundColor: FacePointColors.deepEmerald,
        foregroundColor: Colors.white,
        disabledBackgroundColor: disabledFill,
        disabledForegroundColor: disabledText,
        minimumSize: const Size.fromHeight(56),
        shape: corners,
        textStyle: label,
      ).copyWith(side: ring(null)),
    ),
    outlinedButtonTheme: OutlinedButtonThemeData(
      style: OutlinedButton.styleFrom(
        foregroundColor: dark ? FacePointColors.darkPrimaryText : FacePointColors.darkEmerald,
        disabledForegroundColor: disabledText,
      ).copyWith(side: ring(FacePointColors.primaryGreen)),
    ),
    textButtonTheme: TextButtonThemeData(style: TextButton.styleFrom(foregroundColor: accent)),
    inputDecorationTheme: InputDecorationTheme(
      filled: true,
      fillColor: surface,
      border: field(border),
      enabledBorder: field(border),
      focusedBorder: field(FacePointColors.primaryGreen, 2),
      errorBorder: field(FacePointColors.error),
      focusedErrorBorder: field(FacePointColors.error, 2),
    ),
    progressIndicatorTheme: ProgressIndicatorThemeData(color: dark ? FacePointColors.aiCyan : accent),
  );
}

/// A screen that faces the factory floor: midnight teal with the dark theme.
class KioskScaffold extends StatelessWidget {
  final PreferredSizeWidget? appBar;
  final Widget? body;
  final Widget? bottomNavigationBar;
  const KioskScaffold({super.key, this.appBar, this.body, this.bottomNavigationBar});

  @override
  Widget build(BuildContext context) => Theme(
        data: facePointDarkTheme(),
        child: Scaffold(
          backgroundColor: FacePointColors.darkBackground,
          appBar: appBar,
          body: body,
          bottomNavigationBar: bottomNavigationBar,
        ),
      );
}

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
