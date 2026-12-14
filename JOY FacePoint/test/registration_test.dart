import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:joy_facepoint/core/models/terminal_models.dart';
import 'package:joy_facepoint/core/services/registration_service.dart';
import 'package:joy_facepoint/core/services/roster_service.dart';
import 'package:joy_facepoint/ui/device_registration_screen.dart';
import 'package:joy_facepoint/ui/theme.dart';

const _ok = <String, dynamic>{
  'organizationName': 'Sample Factory',
  'workLocationName': 'Main Plant, Gate 01',
  'serialNumber': 'FP-001',
  'assignedEmployeeId': null,
};
const _result = (
  organizationName: 'Sample Factory',
  workLocationName: 'Main Plant, Gate 01',
  serialNumber: 'FP-001',
  assigned: false,
);

Widget app(Widget child) => MaterialApp(
      theme: facePointTheme(),
      builder: (context, c) => MediaQuery(data: MediaQuery.of(context).copyWith(disableAnimations: true), child: c!),
      home: child,
    );

DeviceRegistrationScreen screen({
  DeviceMode? mode = DeviceMode.factoryKiosk,
  Future<Registration> Function(String)? register,
  bool preview = false,
  VoidCallback? onQr,
  VoidCallback? onDone,
}) =>
    DeviceRegistrationScreen(
      mode: mode,
      register: register ?? (_) async => _result,
      preview: preview,
      device: const {'deviceModel': 'Acme Tab', 'androidSdk': 34},
      version: '0.1.0',
      onQr: onQr ?? () {},
      onDone: onDone ?? () {},
    );

Future<void> tap(WidgetTester tester, Finder finder) async {
  await tester.ensureVisible(finder);
  await tester.pump();
  await tester.tap(finder, warnIfMissed: false);
  await tester.pump();
}

final _field = find.byType(TextField);
final _button = find.widgetWithText(FilledButton, 'Register Device');

void main() {
  group('registerTerminal', () {
    Future<Registration> run(
      DeviceMode mode, {
      Future<Map<String, dynamic>> Function(String)? fetch,
      Future<void> Function(String)? store,
      bool configured = true,
    }) =>
        registerTerminal(
          '  secret-key  ',
          mode,
          fetch: configured ? fetch ?? (_) async => _ok : null,
          store: store ?? (_) async {},
        );

    Future<RegistrationFailure> failure(Future<Registration> future) async {
      try {
        await future;
      } on RegistrationError catch (e) {
        expect('${e.title} ${e.help} $e', isNot(contains('secret-key')));
        return e.kind;
      }
      fail('registration succeeded');
    }

    test('stores the trimmed key only after the server accepts it', () async {
      final calls = <String>[];
      final result = await run(
        DeviceMode.factoryKiosk,
        fetch: (k) async {
          calls.add('fetch $k');
          return _ok;
        },
        store: (k) async => calls.add('store $k'),
      );
      expect(calls, ['fetch secret-key', 'store secret-key']);
      expect(result, _result);
    });

    test('a failed check stores nothing and says why', () async {
      var stored = 0;
      Future<RegistrationFailure> at(int status) => failure(run(
            DeviceMode.factoryKiosk,
            fetch: (_) async => throw RosterException(status, 'relation "x" does not exist'),
            store: (_) async => stored++,
          ));
      expect(await at(401), RegistrationFailure.rejected);
      expect(await at(0), RegistrationFailure.offline);
      expect(await at(404), RegistrationFailure.unavailable);
      expect(await at(500), RegistrationFailure.server);
      expect(await failure(run(DeviceMode.factoryKiosk, configured: false)), RegistrationFailure.notConfigured);
      expect(stored, 0);
    });

    test('the key must match the chosen mode', () async {
      var stored = 0;
      final assigned = {..._ok, 'assignedEmployeeId': 'e1'};
      expect(
          await failure(run(DeviceMode.factoryKiosk, fetch: (_) async => assigned, store: (_) async => stored++)),
          RegistrationFailure.wrongMode);
      expect(await failure(run(DeviceMode.assignedDevice, store: (_) async => stored++)), RegistrationFailure.wrongMode);
      expect(stored, 0);
      expect((await run(DeviceMode.assignedDevice, fetch: (_) async => assigned)).assigned, isTrue);
    });

    test('a key that cannot be saved is not a registration', () async {
      expect(await failure(run(DeviceMode.factoryKiosk, store: (_) async => throw StateError('disk'))),
          RegistrationFailure.storage);
    });
  });

  group('screen', () {
    testWidgets('shows the chosen mode, step and device details', (tester) async {
      for (final mode in DeviceMode.values) {
        await tester.pumpWidget(app(screen(mode: mode)));
        for (final text in ['Register Your Device', 'Step 2 of 4', mode.label, 'Acme Tab', '0.1.0']) {
          expect(find.text(text), findsAtLeastNWidgets(1), reason: text);
        }
        expect(_field, findsOneWidget);
        await tester.pumpWidget(const SizedBox());
      }
    });

    testWidgets('without a mode there is no form', (tester) async {
      await tester.pumpWidget(app(screen(mode: null)));
      expect(find.textContaining('Choose a device mode first'), findsOneWidget);
      expect(_field, findsNothing);
    });

    testWidgets('needs a key, which is hidden until asked for', (tester) async {
      var calls = 0;
      await tester.pumpWidget(app(screen(register: (_) async {
        calls++;
        return _result;
      })));
      await tap(tester, _button);
      await tester.enterText(_field, '   ');
      await tester.pump();
      await tap(tester, _button);
      expect(calls, 0);

      bool hidden() => tester.widget<TextField>(_field).obscureText;
      expect(hidden(), isTrue);
      await tap(tester, find.byTooltip('Show key'));
      expect(hidden(), isFalse);
      await tap(tester, find.byTooltip('Clear'));
      expect(tester.widget<TextField>(_field).controller!.text, isEmpty);
    });

    testWidgets('waits for the server, once, then shows what it confirmed', (tester) async {
      final gate = Completer<Registration>();
      var calls = 0, done = 0;
      await tester.pumpWidget(app(screen(
        register: (_) {
          calls++;
          return gate.future;
        },
        onDone: () => done++,
      )));
      await tester.enterText(_field, 'secret-key');
      await tester.pump();
      await tap(tester, _button);
      expect(find.text('Waiting for server confirmation…'), findsOneWidget);
      await tap(tester, find.byType(FilledButton));
      expect(calls, 1);
      expect(find.text('Device registered'), findsNothing);

      gate.complete(_result);
      await tester.pumpAndSettle();
      expect(find.text('Device registered'), findsOneWidget);
      expect(find.text('Sample Factory'), findsOneWidget);
      expect(find.text('FP-001'), findsOneWidget);
      expect(find.text('secret-key'), findsNothing);
      await tap(tester, find.text('Continue'));
      expect(done, 1);
    });

    testWidgets('a refusal is explained and can be retried', (tester) async {
      await tester.pumpWidget(app(
          screen(register: (_) async => throw const RegistrationError(RegistrationFailure.rejected))));
      await tester.enterText(_field, 'wrong');
      await tester.pump();
      await tap(tester, _button);
      await tester.pumpAndSettle();
      expect(find.text('Registration key rejected'), findsOneWidget);
      expect(_button, findsOneWidget);
      await tester.enterText(_field, 'another');
      await tester.pumpAndSettle();
      expect(find.text('Registration key rejected'), findsNothing);
    });

    testWidgets('the QR option opens and preview sends nothing', (tester) async {
      var qr = 0, calls = 0, done = 0;
      await tester.pumpWidget(app(screen(
        preview: true,
        register: (_) async {
          calls++;
          return _result;
        },
        onQr: () => qr++,
        onDone: () => done++,
      )));
      await tap(tester, find.text('Register using QR Code'));
      expect(qr, 1);
      await tester.enterText(_field, 'anything');
      await tester.pump();
      await tap(tester, _button);
      expect(calls, 0);
      expect(find.textContaining('Preview: nothing is sent'), findsAtLeastNWidgets(1));
      await tap(tester, find.text('Continue to kiosk preview'));
      expect(done, 1);
    });

    testWidgets('fits small phones, tablet and landscape, also with large text', (tester) async {
      addTearDown(tester.view.reset);
      tester.view.devicePixelRatio = 1;
      for (final size in const [
        Size(320, 568),
        Size(360, 740),
        Size(393, 852),
        Size(430, 932),
        Size(800, 1280),
        Size(1280, 800),
      ]) {
        for (final scale in [1.0, 1.5]) {
          tester.view.physicalSize = size;
          await tester.pumpWidget(app(MediaQuery(
            data: MediaQueryData(size: size, textScaler: TextScaler.linear(scale), disableAnimations: true),
            child: screen(preview: true),
          )));
          await tester.pumpAndSettle();
          expect(tester.takeException(), isNull, reason: '$size x$scale');
          await tester.pumpWidget(const SizedBox());
        }
      }
    });
  });
}
