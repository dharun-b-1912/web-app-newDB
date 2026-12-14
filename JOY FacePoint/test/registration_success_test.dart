import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:joy_facepoint/core/services/registration_service.dart';
import 'package:joy_facepoint/core/services/roster_service.dart';
import 'package:joy_facepoint/ui/registration_success_screen.dart';
import 'package:joy_facepoint/ui/theme.dart';

Registration reg({bool assigned = false, String location = 'Main Plant, Gate 01'}) => (
      terminalId: 'term-0000-9f3a',
      organizationName: 'Sample Factory',
      workLocationName: location,
      serialNumber: 'FP-001',
      assigned: assigned,
    );

final _at = DateTime.utc(2026, 12, 14, 9, 30);
Confirmed confirmed({bool assigned = false, String location = 'Main Plant, Gate 01', bool offline = false}) =>
    (registration: reg(assigned: assigned, location: location), at: _at, offline: offline);

Widget app(Widget child) => MaterialApp(
      theme: facePointTheme(),
      builder: (context, c) => MediaQuery(data: MediaQuery.of(context).copyWith(disableAnimations: true), child: c!),
      home: child,
    );

RegistrationSuccessScreen screen({
  Confirmed? known,
  Future<Confirmed> Function()? status,
  Future<void> Function()? onContinue,
  VoidCallback? onBackToSetup,
}) =>
    RegistrationSuccessScreen(
      known: known,
      status: status ?? () async => throw const RegistrationError(RegistrationFailure.notRegistered),
      preview: false,
      onContinue: onContinue ?? () async {},
      onBackToSetup: onBackToSetup ?? () {},
    );

Future<void> tap(WidgetTester tester, Finder finder) async {
  await tester.ensureVisible(finder);
  await tester.pump();
  await tester.tap(finder, warnIfMissed: false);
  await tester.pumpAndSettle();
}

const _success = 'Device Registered Successfully!';
const _cta = 'Continue to Factory Setup';

void main() {
  group('registrationStatus', () {
    const json = <String, dynamic>{
      'terminalId': 'term-0000-9f3a',
      'organizationName': 'Sample Factory',
      'workLocationName': 'Main Plant, Gate 01',
      'serialNumber': 'FP-001',
      'assignedEmployeeId': null,
    };
    Future<Confirmed> ask({String key = 'k', Object? error, Confirmed? cached}) => registrationStatus(
          key,
          fetch: (_) async => error == null ? json : throw error,
          cached: cached,
          now: _at,
        );
    Future<RegistrationFailure> failure(Future<Confirmed> f) =>
        f.then((_) => fail('confirmed'), onError: (Object e) => (e as RegistrationError).kind);

    test('asks the server with the stored key', () async {
      expect(await ask(), confirmed());
    });

    test('offline shows only what the server said before', () async {
      const offline = RosterException(0, 'x');
      expect(await ask(error: offline, cached: confirmed()), confirmed(offline: true));
      expect(await failure(ask(error: offline)), RegistrationFailure.offline);
    });

    test('a refused or missing key is never confirmed, cache or not', () async {
      expect(await failure(ask(error: const RosterException(401, 'x'), cached: confirmed())),
          RegistrationFailure.rejected);
      expect(await failure(ask(key: '', cached: confirmed())), RegistrationFailure.notRegistered);
    });
  });

  testWidgets('shows what the server confirmed, for each mode', (tester) async {
    for (final (assigned, mode) in [(false, 'Factory Kiosk'), (true, 'Assigned Device')]) {
      await tester.pumpWidget(app(screen(known: confirmed(assigned: assigned))));
      await tester.pumpAndSettle();
      for (final text in [
        _success,
        'REGISTRATION VERIFIED',
        'DEVICE SETUP',
        'Step 3 of 4',
        'Sample Factory',
        'Main Plant, Gate 01',
        'FP-001',
        '••••9f3a',
        mode,
        _cta,
      ]) {
        expect(find.text(text), findsOneWidget, reason: '$mode $text');
      }
      expect(find.text('Active'), findsNWidgets(2)); // record status and activation
      expect(find.textContaining('term-0000'), findsNothing);
      expect(find.byTooltip('Back'), findsNothing);
      await tester.pumpWidget(const SizedBox());
    }
  });

  testWidgets('a location the server left empty is shown as not available', (tester) async {
    await tester.pumpWidget(app(screen(known: confirmed(location: ''))));
    await tester.pumpAndSettle();
    expect(find.text('Not available'), findsAtLeastNWidgets(1));
    expect(tester.takeException(), isNull);
  });

  testWidgets('the details sheet opens and closes, without inventing fields', (tester) async {
    await tester.pumpWidget(app(screen(known: confirmed())));
    await tester.pumpAndSettle();
    await tap(tester, find.text('View Registration Details'));
    expect(find.text('Registration Details'), findsOneWidget);
    expect(find.text('Not sent by the server'), findsNWidgets(2));
    await tap(tester, find.text('Close'));
    expect(find.text('Registration Details'), findsNothing);
  });

  testWidgets('continue opens the next screen once', (tester) async {
    var calls = 0;
    final gate = Completer<void>();
    await tester.pumpWidget(app(screen(
        known: confirmed(),
        onContinue: () {
          calls++;
          return gate.future;
        })));
    await tester.pumpAndSettle();
    await tap(tester, find.text(_cta));
    await tap(tester, find.text(_cta));
    expect(calls, 1);
    gate.complete();
  });

  testWidgets('without a result it asks the server and shows nothing until then', (tester) async {
    final gate = Completer<Confirmed>();
    await tester.pumpWidget(app(screen(status: () => gate.future)));
    await tester.pump();
    expect(find.text(_success), findsNothing);
    expect(find.text(_cta), findsNothing);
    gate.complete(confirmed(offline: true));
    await tester.pumpAndSettle();
    expect(find.text(_success), findsOneWidget);
    expect(find.textContaining('Offline'), findsOneWidget);
    expect(find.text('Active when last checked'), findsNWidgets(2));
  });

  testWidgets('a refused key cannot continue', (tester) async {
    var back = 0;
    await tester.pumpWidget(app(screen(
      status: () async => throw const RegistrationError(RegistrationFailure.rejected),
      onBackToSetup: () => back++,
    )));
    await tester.pumpAndSettle();
    expect(find.text('This device is not authorized'), findsOneWidget);
    expect(find.text(_success), findsNothing);
    expect(find.text(_cta), findsNothing);
    await tap(tester, find.text('Back to setup'));
    expect(back, 1);
  });

  testWidgets('a failed lookup can be retried', (tester) async {
    var calls = 0;
    await tester.pumpWidget(app(screen(status: () async {
      if (++calls == 1) throw const RegistrationError(RegistrationFailure.offline);
      return confirmed();
    })));
    await tester.pumpAndSettle();
    expect(find.text('We couldn\'t retrieve your device registration details.'), findsOneWidget);
    expect(find.text(_success), findsNothing);
    await tap(tester, find.text('Retry'));
    expect(find.text(_success), findsOneWidget);
    expect(calls, 2);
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
          child: screen(known: confirmed(offline: true)),
        )));
        await tester.pumpAndSettle();
        expect(tester.takeException(), isNull, reason: '$size x$scale');
        await tester.pumpWidget(const SizedBox());
      }
    }
  });
}
