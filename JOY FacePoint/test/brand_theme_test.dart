import 'dart:io';
import 'dart:math';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:joy_facepoint/ui/onboarding_widgets.dart';
import 'package:joy_facepoint/ui/theme.dart';
import 'package:joy_facepoint/ui/verification_success_screen.dart';
import 'package:joy_facepoint/core/models/terminal_models.dart';

/// WCAG contrast ratio.
double contrast(Color a, Color b) {
  final x = a.computeLuminance(), y = b.computeLuminance();
  return (max(x, y) + 0.05) / (min(x, y) + 0.05);
}

void main() {
  test('the official brand tokens', () {
    expect(FacePointColors.primaryGreen, const Color(0xFF16A34A));
    expect(FacePointColors.electricLime, const Color(0xFFAEF000));
    expect(FacePointColors.deepEmerald, const Color(0xFF087A3B));
    expect(FacePointColors.aiCyan, const Color(0xFF16C7E8));
    expect(FacePointColors.darkBackground, const Color(0xFF031F20));
    expect(FacePointColors.lightBackground, const Color(0xFFF5FAF7));
  });

  test('text is readable on the surfaces it is used on', () {
    const white = Colors.white;
    for (final (name, fg, bg) in [
      ('button', white, FacePointColors.deepEmerald),
      ('light heading', FacePointColors.lightPrimaryText, FacePointColors.lightBackground),
      ('light description', FacePointColors.lightSecondaryText, white),
      ('emerald on white', FacePointColors.darkEmerald, white),
      ('cyan on white', FacePointColors.cyanDeep, white),
      ('warning on white', FacePointColors.warningText, white),
      ('dark heading', FacePointColors.darkPrimaryText, FacePointColors.darkBackground),
      ('dark description', FacePointColors.darkSecondaryText, FacePointColors.darkCard),
      ('cyan on dark', FacePointColors.aiCyan, FacePointColors.darkBackground),
      ('lime on dark', FacePointColors.electricLime, FacePointColors.darkCard),
      ('error text on dark', FacePointColors.errorOnDark, FacePointColors.darkSurface),
    ]) {
      expect(contrast(fg, bg), greaterThanOrEqualTo(4.5), reason: name);
    }
  });

  test('both themes use the emerald button, and dark text buttons stay readable', () {
    for (final theme in [facePointTheme(), facePointDarkTheme()]) {
      final style = theme.filledButtonTheme.style!;
      expect(style.backgroundColor!.resolve({}), FacePointColors.deepEmerald);
      expect(style.foregroundColor!.resolve({}), Colors.white);
      expect(style.side!.resolve({WidgetState.focused})!.color, isNot(Colors.transparent));
    }
    final text = facePointDarkTheme().textButtonTheme.style!.foregroundColor!.resolve({})!;
    expect(contrast(text, FacePointColors.darkBackground), greaterThanOrEqualTo(4.5));
  });

  testWidgets('a status note stays readable on a light page', (tester) async {
    for (final color in [FacePointColors.warning, FacePointColors.success, FacePointColors.aiCyan]) {
      await tester.pumpWidget(MaterialApp(home: SetupNote('note', color)));
      final shown = tester.widget<Text>(find.text('note')).style!.color!;
      expect(contrast(shown, FacePointColors.lightBackground), greaterThanOrEqualTo(4.5));
    }
  });

  test('every colour comes from the theme file', () {
    final stray = RegExp(r'\bColor\(0x|\bColors\.(blue|indigo|green|orange|purple|amber|cyan|teal|red|lightBlue)');
    final found = [
      for (final f in Directory('lib').listSync(recursive: true).whereType<File>())
        if (f.path.endsWith('.dart') && !f.path.endsWith('theme.dart'))
          for (final (i, line) in f.readAsLinesSync().indexed)
            if (stray.hasMatch(line)) '${f.path}:${i + 1} ${line.trim()}',
    ];
    expect(found, isEmpty, reason: found.join('\n'));
  });

  testWidgets('a match made only on this device is not shown in success green', (tester) async {
    await tester.pumpWidget(MaterialApp(
      theme: facePointTheme(),
      home: VerificationSuccessScreen(
        action: AttendanceAction.checkIn,
        organization: 'Org',
        location: 'Gate',
        terminal: 'K1',
        preview: true,
        person: (name: 'Asha', code: 'E1', shift: '', earlier: null, remaining: const Duration(seconds: 30)),
        record: () async => ScanResult.refused(AttendanceAction.checkIn, 'no', DateTime(2026)),
        onRecorded: (_) {},
        onRetry: () {},
        onCancel: () {},
      ),
    ));
    expect(tester.widget<Icon>(find.byIcon(Icons.check_circle)).color, FacePointColors.aiCyan);
    await tester.pumpWidget(const SizedBox());
  });
}
