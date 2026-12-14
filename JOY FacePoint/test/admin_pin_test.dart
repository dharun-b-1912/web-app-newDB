import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:joy_facepoint/core/services/roster_service.dart';
import 'package:joy_facepoint/ui/admin_pin_dialog.dart';

void main() {
  Future<List<bool>> open(WidgetTester tester, Future<void> Function(String) unlock) async {
    final results = <bool>[];
    await tester.pumpWidget(
      MaterialApp(
        home: Builder(
          builder: (context) => TextButton(
            onPressed: () async => results.add(await askAdminPin(context, unlock)),
            child: const Text('OPEN'),
          ),
        ),
      ),
    );
    await tester.tap(find.text('OPEN'));
    await tester.pumpAndSettle();
    return results;
  }

  Future<void> submit(WidgetTester tester, String pin) async {
    await tester.enterText(find.byType(TextField), pin);
    await tester.tap(find.text('Unlock'));
    await tester.pumpAndSettle();
  }

  testWidgets('only a PIN the server accepts opens, and the PIN is hidden', (tester) async {
    final asked = <String>[];
    final results = await open(tester, (pin) async {
      asked.add(pin);
      if (pin != '482913') throw const RosterException(403, 'Wrong admin PIN');
    });
    expect(tester.widget<TextField>(find.byType(TextField)).obscureText, true);
    await tester.tap(find.text('Unlock'));
    await tester.pumpAndSettle();
    expect(asked, isEmpty);
    await submit(tester, '000000');
    expect(find.text('Wrong admin PIN'), findsOneWidget);
    expect(results, isEmpty);
    await submit(tester, '482913');
    expect(results, [true]);
  });

  testWidgets('without the server it stays shut and says why', (tester) async {
    for (final (status, text) in [(0, 'need a connection'), (400, 'does not support'), (401, 'no longer authorized')]) {
      final results = await open(tester, (_) async => throw RosterException(status, 'x'));
      await submit(tester, '1234');
      expect(find.textContaining(text), findsOneWidget, reason: text);
      await tester.tap(find.text('Cancel'));
      await tester.pumpAndSettle();
      expect(results, [false]);
    }
  });
}
