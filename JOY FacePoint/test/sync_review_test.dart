import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:joy_facepoint/core/models/terminal_models.dart';
import 'package:joy_facepoint/core/services/registration_service.dart';
import 'package:joy_facepoint/core/services/setup_service.dart';
import 'package:joy_facepoint/ui/sync_review_screen.dart';
import 'package:joy_facepoint/ui/theme.dart';

final _at = DateTime.utc(2026, 12, 14, 9, 30);

FactoryAssignment _factory({bool offline = false, Object? location}) => (
  confirmed: (
    registration: (
      terminalId: 't-1',
      organizationName: 'Sample Factory',
      workLocationName: 'Main Plant',
      serialNumber: 'FP-001',
      assigned: false,
    ),
    at: _at,
    offline: offline,
  ),
  location: readWorkLocation(location),
);

SetupData _data({bool offline = false, Object? location}) => (
  factory: _factory(offline: offline, location: location),
  setup: const AttendanceSetup({
    'timezone': 'Asia/Kolkata',
    'staff': 2,
    'shifts': [
      {'name': 'Night Shift', 'timing': '22:00 - 06:00', 'employees': 2},
    ],
    'policies': [
      {'name': 'Factory Policy', 'rules': {}},
    ],
  }),
);

const SyncState _idle = (
  online: true,
  pending: 0,
  synced: 0,
  review: 0,
  rosterAt: null,
  lastFailure: null,
  offlineProblem: null,
);

OfflineAttendanceEvent _event(SyncStatus status, {String? note}) => OfflineAttendanceEvent(
  eventId: 'e-$status-$note',
  monotonicSeq: 1,
  organizationId: 'o',
  terminalId: 't',
  employeeId: 'emp',
  employeeCode: 'E1',
  employeeName: 'A',
  punchPin: '1',
  action: AttendanceAction.checkIn,
  capturedAtIso: _at.toIso8601String(),
  similarityScore: 1,
  livenessScore: 1,
  modelVersion: 'm',
  isOfflineCaptured: true,
  confidenceLevel: 'PROVISIONAL_OFFLINE',
  payloadSignature: 'x' * 64,
  syncStatus: status,
  syncNote: note,
);

Widget app(Widget child) => MaterialApp(
  theme: facePointTheme(),
  builder: (context, c) => MediaQuery(data: MediaQuery.of(context).copyWith(disableAnimations: true), child: c!),
  home: child,
);

SyncReviewScreen screen({
  Future<SetupData> Function()? check,
  SyncState Function()? sync,
  Future<String> Function()? syncNow,
  VoidCallback? onContinue,
  VoidCallback? onExit,
}) => SyncReviewScreen(
  factory: () async => _factory(offline: true),
  check: check ?? () async => _data(),
  changes: ChangeNotifier(),
  sync: sync ?? () => _idle,
  syncNow: syncNow ?? () async => 'No pending records',
  preview: false,
  onViewFactory: () {},
  onViewShifts: () {},
  onContinue: onContinue ?? () {},
  onExit: onExit ?? () {},
);

Future<void> tap(WidgetTester tester, Finder finder) async {
  await tester.ensureVisible(finder);
  await tester.pump();
  await tester.tap(finder, warnIfMissed: false);
  await tester.pumpAndSettle();
}

const _cta = 'Complete Device Setup';

bool enabled(WidgetTester tester) =>
    tester.widget<FilledButton>(find.ancestor(of: find.text(_cta), matching: find.byType(FilledButton))).onPressed !=
    null;

void main() {
  test('pending punches are counted and only their failures are reported', () {
    final state = syncState(
      [
        _event(SyncStatus.pending, note: 'Could not reach the server'),
        _event(SyncStatus.pending, note: 'Captured offline (awaiting connectivity)'),
        _event(SyncStatus.synced, note: 'Accepted by the server'),
        _event(SyncStatus.flagged, note: 'Stored, but not linked to an employee'),
      ],
      online: false,
      rosterAt: _at,
      offlineProblem: null,
    );
    expect((state.pending, state.synced, state.review), (2, 1, 1));
    expect(state.lastFailure, 'Could not reach the server');
    expect(state.online, false);
  });

  testWidgets('a server answer shows connected, the review and a ready checklist', (tester) async {
    await tester.pumpWidget(app(screen()));
    await tester.pumpAndSettle();
    for (final text in [
      'Sync Settings & Review',
      'Connected to the attendance service',
      'This device has not completed its first synchronization yet.',
      'Night Shift',
      'Factory Policy',
      'Completed',
      'Not applicable',
    ]) {
      expect(find.text(text), findsAtLeastNWidgets(1), reason: text);
    }
    expect(find.byType(Switch), findsNothing);
    expect(find.textContaining('Verified'), findsNothing);
    expect(enabled(tester), true);
  });

  testWidgets('offline is shown apart from a server that does not answer', (tester) async {
    for (final (online, title) in [(false, 'Offline'), (true, 'Server not reachable')]) {
      await tester.pumpWidget(
        app(
          screen(
            check: () async => throw const RegistrationError(RegistrationFailure.offline),
            sync: () => (
              online: online,
              pending: 3,
              synced: 0,
              review: 0,
              rosterAt: null,
              lastFailure: 'Could not reach the server',
              offlineProblem: null,
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.text(title), findsAtLeastNWidgets(1));
      expect(find.text('Connected to the attendance service'), findsNothing);
      expect(find.text('3'), findsOneWidget);
      expect(find.text('Could not reach the server'), findsOneWidget);
      expect(find.text('Failed'), findsAtLeastNWidgets(1));
      expect(enabled(tester), false);
      await tester.pumpWidget(const SizedBox());
    }
  });

  testWidgets('an inactive factory blocks completion', (tester) async {
    await tester.pumpWidget(app(screen(check: () async => _data(location: {'isActive': false}))));
    await tester.pumpAndSettle();
    expect(enabled(tester), false);
    expect(find.text('Some required setup items need attention before activation.'), findsOneWidget);
  });

  testWidgets('sync now runs once at a time and shows the service message', (tester) async {
    var runs = 0;
    final gate = Completer<String>();
    await tester.pumpWidget(
      app(
        screen(
          syncNow: () {
            runs++;
            return gate.future;
          },
        ),
      ),
    );
    await tester.pumpAndSettle();
    await tester.ensureVisible(find.text('Sync Now'));
    await tester.pump();
    await tester.tap(find.text('Sync Now'));
    await tester.pump();
    await tester.tap(find.byType(OutlinedButton).last, warnIfMissed: false);
    expect(runs, 1);
    gate.complete('2 records still pending');
    await tester.pumpAndSettle();
    expect(find.text('2 records still pending'), findsOneWidget);
  });

  testWidgets('success appears only after a fresh server answer', (tester) async {
    var checks = 0, continued = 0;
    final gate = Completer<SetupData>();
    await tester.pumpWidget(
      app(screen(check: () => ++checks == 1 ? Future.value(_data()) : gate.future, onContinue: () => continued++)),
    );
    await tester.pumpAndSettle();
    await tester.ensureVisible(find.text(_cta));
    await tester.pump();
    await tester.tap(find.text(_cta));
    await tester.pump();
    await tester.tap(find.byType(FilledButton).last, warnIfMissed: false);
    expect(checks, 2);
    expect(find.text('JOY FacePoint Setup Completed!'), findsNothing);
    gate.complete(_data());
    await tester.pumpAndSettle();
    expect(find.text('JOY FacePoint Setup Completed!'), findsOneWidget);
    await tap(tester, find.text('Continue to Employee Enrollment'));
    expect(continued, 1);
  });

  testWidgets('a failed completion stays here and can be retried', (tester) async {
    var checks = 0;
    await tester.pumpWidget(
      app(
        screen(
          check: () async => ++checks == 2 ? throw const RegistrationError(RegistrationFailure.rejected) : _data(),
        ),
      ),
    );
    await tester.pumpAndSettle();
    await tap(tester, find.text(_cta));
    expect(find.textContaining('Device setup could not be completed.'), findsOneWidget);
    expect(find.text('JOY FacePoint Setup Completed!'), findsNothing);
    await tap(tester, find.text('Check Connection'));
    await tap(tester, find.text(_cta));
    expect(find.text('JOY FacePoint Setup Completed!'), findsOneWidget);
  });

  testWidgets('save and exit leaves without completing', (tester) async {
    var exits = 0;
    await tester.pumpWidget(app(screen(onExit: () => exits++)));
    await tester.pumpAndSettle();
    await tap(tester, find.text('Save & Exit'));
    expect(exits, 1);
  });

  testWidgets('fits small phones, tablet and landscape, also with large text', (tester) async {
    addTearDown(tester.view.reset);
    tester.view.devicePixelRatio = 1;
    for (final size in const [Size(320, 568), Size(393, 852), Size(800, 1280), Size(1280, 800)]) {
      for (final scale in [1.0, 1.5]) {
        tester.view.physicalSize = size;
        await tester.pumpWidget(
          app(
            MediaQuery(
              data: MediaQueryData(size: size, textScaler: TextScaler.linear(scale), disableAnimations: true),
              child: screen(),
            ),
          ),
        );
        await tester.pumpAndSettle();
        expect(tester.takeException(), isNull, reason: '$size x$scale');
        await tester.pumpWidget(const SizedBox());
      }
    }
  });
}
