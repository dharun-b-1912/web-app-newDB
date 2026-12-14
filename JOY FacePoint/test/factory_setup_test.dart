import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:joy_facepoint/core/services/registration_service.dart';
import 'package:joy_facepoint/core/services/roster_service.dart';
import 'package:joy_facepoint/ui/factory_setup_screen.dart';
import 'package:joy_facepoint/ui/theme.dart';

final _at = DateTime.utc(2026, 12, 14, 9, 30);

const _site = <String, dynamic>{
  'code': 'PLANT-1',
  'type': 'FACTORY',
  'address': '12 Industrial Estate',
  'city': 'Chennai',
  'state': 'Tamil Nadu',
  'postalCode': '600058',
  'country': 'India',
  'latitude': 13.0827,
  // Postgres NUMERIC arrives as text.
  'longitude': '80.2707',
  'geofenceRadiusMeters': '150.00',
  'isActive': true,
};

FactoryAssignment assignment({String name = 'Main Plant', Object? site = _site, bool offline = false}) => (
      confirmed: (
        registration: (
          terminalId: 't-1',
          organizationName: 'Sample Factory',
          workLocationName: name,
          serialNumber: 'FP-001',
          assigned: false,
        ),
        at: _at,
        offline: offline,
      ),
      location: readWorkLocation(site),
    );

Widget app(Widget child) => MaterialApp(
      theme: facePointTheme(),
      builder: (context, c) => MediaQuery(data: MediaQuery.of(context).copyWith(disableAnimations: true), child: c!),
      home: child,
    );

FactorySetupScreen screen({
  Future<FactoryAssignment> Function()? load,
  Future<void> Function()? onContinue,
  VoidCallback? onLater,
}) =>
    FactorySetupScreen(
      load: load ?? () async => assignment(),
      preview: false,
      onContinue: onContinue ?? () async {},
      onLater: onLater ?? () {},
    );

Future<void> tap(WidgetTester tester, Finder finder) async {
  await tester.ensureVisible(finder);
  await tester.pump();
  await tester.tap(finder, warnIfMissed: false);
  await tester.pumpAndSettle();
}

const _cta = 'Confirm & Continue';

void main() {
  group('factoryAssignment', () {
    Map<String, dynamic> json() => {
          'terminalId': 't-1',
          'organizationName': 'Sample Factory',
          'workLocationName': 'Main Plant',
          'serialNumber': 'FP-001',
          'assignedEmployeeId': null,
          'workLocation': _site,
        };

    test('reads the location the server assigned, numbers or text', () async {
      final result = await factoryAssignment('k',
          fetch: (_) async => json(), cached: null, cachedLocation: null, now: _at);
      expect(result, assignment());
      expect(result.location.longitude, 80.2707);
      expect(result.location.radiusMeters, 150);
    });

    test('an older server without details leaves them unknown', () {
      expect(readWorkLocation(null).address, isNull);
      expect(readWorkLocation(null).active, isNull);
    });

    test('offline keeps the cached details', () async {
      final result = await factoryAssignment('k',
          fetch: (_) async => throw const RosterException(0, 'x'),
          cached: assignment().confirmed,
          cachedLocation: _site,
          now: _at);
      expect(result, assignment(offline: true));
    });
  });

  testWidgets('shows the assigned factory and what is not supported', (tester) async {
    await tester.pumpWidget(app(screen()));
    await tester.pumpAndSettle();
    for (final text in [
      'Factory Setup',
      'Step 4 of 4',
      'Device: FP-001',
      'PLANT-1',
      '12 Industrial Estate',
      'Chennai',
      '600058',
      '13.0827, 80.2707',
      '150 m',
      'Active',
      'Confirmed',
      'Gates are not set up separately. This device records attendance for the whole location.',
    ]) {
      expect(find.text(text), findsAtLeastNWidgets(1), reason: text);
    }
    expect(find.byType(DropdownButton<String>), findsNothing);
  });

  testWidgets('missing details say so', (tester) async {
    await tester.pumpWidget(app(screen(load: () async => assignment(site: null))));
    await tester.pumpAndSettle();
    expect(find.text('Not available'), findsAtLeastNWidgets(5));
  });

  testWidgets('continues only after the server confirms again, once', (tester) async {
    var loads = 0, next = 0;
    final gate = Completer<FactoryAssignment>();
    await tester.pumpWidget(app(screen(
      load: () => ++loads == 1 ? Future.value(assignment()) : gate.future,
      onContinue: () async => next++,
    )));
    await tester.pumpAndSettle();
    await tester.ensureVisible(find.text(_cta));
    await tester.tap(find.text(_cta));
    await tester.pump();
    await tester.tap(find.byType(FilledButton), warnIfMissed: false);
    expect(loads, 2);
    expect(next, 0);
    gate.complete(assignment());
    await tester.pumpAndSettle();
    expect(next, 1);
  });

  testWidgets('a changed or unreachable assignment does not continue', (tester) async {
    for (final (answer, message) in [
      (assignment(name: 'Other Plant'), 'The assignment changed on the server. Review it and confirm again.'),
      (assignment(offline: true), 'Connect to the internet to confirm the assignment.'),
    ]) {
      var loads = 0, next = 0;
      await tester.pumpWidget(app(screen(
        load: () async => ++loads == 1 ? assignment() : answer,
        onContinue: () async => next++,
      )));
      await tester.pumpAndSettle();
      await tap(tester, find.text(_cta));
      expect(find.text(message), findsOneWidget);
      expect(next, 0);
      await tester.pumpWidget(const SizedBox());
    }
  });

  testWidgets('an inactive factory cannot be confirmed', (tester) async {
    await tester.pumpWidget(app(screen(load: () async => assignment(site: {..._site, 'isActive': false}))));
    await tester.pumpAndSettle();
    expect(find.text('This factory is currently inactive and cannot be assigned.'), findsOneWidget);
    expect(tester.widget<FilledButton>(find.byType(FilledButton)).onPressed, isNull);
  });

  testWidgets('a failed load can be retried, and later leaves setup', (tester) async {
    var loads = 0, later = 0;
    await tester.pumpWidget(app(screen(
      load: () async => ++loads == 1
          ? throw const RegistrationError(RegistrationFailure.offline)
          : assignment(),
      onLater: () => later++,
    )));
    await tester.pumpAndSettle();
    expect(find.text('Unable to load the factory location.'), findsOneWidget);
    await tap(tester, find.text('Retry'));
    expect(find.text('Device: FP-001'), findsOneWidget);
    await tap(tester, find.text('Finish Later'));
    expect(later, 1);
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
          child: screen(load: () async => assignment(offline: true)),
        )));
        await tester.pumpAndSettle();
        expect(tester.takeException(), isNull, reason: '$size x$scale');
        await tester.pumpWidget(const SizedBox());
      }
    }
  });
}
