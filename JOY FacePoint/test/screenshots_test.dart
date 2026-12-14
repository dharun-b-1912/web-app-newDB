// Renders docs/screens/*.png from sample data:
//   $env:SCREENSHOTS=1; flutter test --update-goldens test/screenshots_test.dart
import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:joy_facepoint/core/models/terminal_models.dart';
import 'package:joy_facepoint/ui/preview_data.dart';
import 'package:joy_facepoint/ui/kiosk_home_screen.dart';
import 'package:joy_facepoint/ui/result_screen.dart';
import 'package:joy_facepoint/ui/scan_screen.dart';
import 'package:joy_facepoint/ui/device_mode_screen.dart';
import 'package:joy_facepoint/ui/qr_scanner_screen.dart';
import 'package:joy_facepoint/core/services/qr_camera.dart';
import 'package:joy_facepoint/core/services/qr_validation.dart';
import 'package:joy_facepoint/ui/device_registration_screen.dart';
import 'package:joy_facepoint/ui/registration_success_screen.dart';
import 'package:joy_facepoint/ui/employee_verification_screen.dart';
import 'package:joy_facepoint/core/services/camera_check.dart';
import 'package:joy_facepoint/ui/enrollment_home_screen.dart';
import 'package:joy_facepoint/ui/enrollment_preparation_screen.dart';
import 'package:joy_facepoint/ui/enrollment_review_screen.dart';
import 'package:joy_facepoint/ui/enrollment_success_screen.dart';
import 'package:joy_facepoint/ui/factory_setup_screen.dart';
import 'package:joy_facepoint/ui/face_capture_screen.dart';
import 'package:joy_facepoint/ui/shift_policy_screen.dart';
import 'package:joy_facepoint/ui/sync_review_screen.dart';
import 'package:joy_facepoint/core/services/registration_service.dart';
import 'package:joy_facepoint/ui/theme.dart';
import 'package:joy_facepoint/ui/welcome_screen.dart';
import 'package:shared_preferences/shared_preferences.dart';

Future<void> loadFont(String family, List<String> files) async {
  final root = '${Platform.environment['FLUTTER_ROOT']}/bin/cache/artifacts/material_fonts';
  final loader = FontLoader(family);
  for (final file in files) {
    loader.addFont(File('$root/$file').readAsBytes().then((b) => ByteData.sublistView(b)));
  }
  await loader.load();
}

void main() {
  final wanted = Platform.environment.containsKey('SCREENSHOTS');

  testWidgets('render the kiosk screens', (tester) async {
    SharedPreferences.setMockInitialValues({});
    await tester.runAsync(() async {
      await loadFont('Roboto', ['roboto-regular.ttf', 'roboto-medium.ttf', 'roboto-bold.ttf', 'roboto-black.ttf']);
      await loadFont('MaterialIcons', ['materialicons-regular.otf']);
    });
    addTearDown(tester.view.reset);
    tester.view.devicePixelRatio = 2;
    tester.view.physicalSize = const Size(786, 1704);
    tester.platformDispatcher.accessibilityFeaturesTestValue = const FakeAccessibilityFeatures(disableAnimations: true);
    addTearDown(tester.platformDispatcher.clearAccessibilityFeaturesTestValue);

    KioskHomeScreen home() => KioskHomeScreen(
          organization: previewOrganization,
          location: previewLocation,
          terminal: previewStaff.device,
          online: true,
          serverReachable: true,
          lastSync: previewNow,
          now: previewNow,
          pendingCount: 0,
          preview: true,
          breaksEnabled: true,
          checkCamera: () async => CameraStatus.ready,
          onStart: (_) async {},
          onAdmin: () {},
        );
    final screens = <String, Widget>{
      '0-welcome': WelcomeScreen(
        status: DeviceStatus.notRegistered,
        online: true,
        preview: true,
        version: '0.1.0',
        onStartSetup: () async {},
        onVerifyDevice: () async {},
        onSettings: () {},
      ),
      '0b-setup-mode': DeviceModeScreen(onContinue: (_) async {}),
      '0c-registration': DeviceRegistrationScreen(
        mode: DeviceMode.factoryKiosk,
        register: (_) async => throw const RegistrationError(RegistrationFailure.offline),
        preview: false,
        device: const {'deviceModel': 'Acme Tab', 'androidSdk': 34},
        version: '0.1.0',
        onQr: () {},
        onRegistered: (_) {},
      ),
      '0e-registered': RegistrationSuccessScreen(
        known: (registration: previewRegistration(assigned: false), at: previewNow, offline: false),
        status: () async => throw UnimplementedError(),
        preview: true,
        onContinue: () async {},
        onBackToSetup: () {},
      ),
      '0f-factory-setup': FactorySetupScreen(
          load: () async => previewFactory(), preview: true, onContinue: () async {}, onLater: () {}),
      '0g-shift-policy': ShiftPolicyScreen(
          load: () async => previewSetup(), preview: true, onContinue: () async {}, onLater: () {}),
      '0h-sync-review': SyncReviewScreen(
          factory: () async => previewFactory(),
          check: () async => previewSetup(),
          changes: ChangeNotifier(),
          sync: () => previewSync,
          syncNow: () async => '',
          preview: true,
          onViewFactory: () {},
          onViewShifts: () {},
          onContinue: () {},
          onExit: () {}),
      '0i-enrollment-home': EnrollmentHomeScreen(
          load: () async => previewStaff,
          cached: () => null,
          check: (m, p) async => false,
          preview: true,
          onSelected: (_, _) {},
          onDone: () {}),
      '0j-employee-verification': EmployeeVerificationScreen(
          member: previewStaff.members[1],
          factory: previewStaff.factory,
          verify: () async => previewEligibility(previewStaff.members[1]),
          preview: true,
          onContinue: () {},
          onDone: () {}),
      '0k-enrollment-preparation': EnrollmentPreparationScreen(
          member: previewStaff.members[1],
          factory: previewStaff.factory,
          verify: () async => previewEligibility(previewStaff.members[1]),
          checkCamera: () async => CameraStatus.ready,
          preview: true,
          onStart: () {},
          onDone: () {}),
      '0l-front-capture': FaceCaptureScreen(
          member: previewStaff.members[1],
          camera: PreviewFaceCamera.new,
          evaluate: previewEvaluation,
          verify: () async => previewEligibility(previewStaff.members[1]),
          preview: true,
          onDone: (_) => null),
      '0m-multi-angle-capture': FaceCaptureScreen(
          member: previewStaff.members[1],
          front: previewCapture(),
          camera: PreviewFaceCamera.new,
          evaluate: previewEvaluation,
          verify: () async => previewEligibility(previewStaff.members[1]),
          preview: true,
          onDone: (_) => null),
      '0n-enrollment-review': EnrollmentReviewScreen(
          member: previewStaff.members[1],
          factory: previewStaff.factory,
          organization: 'Sample Organization',
          captures: [previewCapture(), previewCapture(), previewCapture()],
          verify: () async => previewEligibility(previewStaff.members[1]),
          submit: (_) async {},
          preview: true,
          onSubmitted: () {},
          onDone: () {}),
      '0o-enrollment-success': EnrollmentSuccessScreen(
          member: previewStaff.members[1],
          factory: previewStaff.factory,
          organization: 'Sample Organization',
          device: previewStaff.device,
          verify: () async => previewConfirmation(previewStaff.members[1]),
          preview: true,
          onHome: () {},
          onDone: () {}),
      '0d-qr-scanner': QrScannerScreen(
          mode: DeviceMode.factoryKiosk, camera: DeviceQrCamera.new, validate: pendingValidator, preview: true),
      '1-kiosk-home': home(),
      '2-face-scan': ScanScreen(
        action: AttendanceAction.checkIn,
        camera: const ColoredBox(
          color: FacePointColors.navy2,
          child: Icon(Icons.person, size: 200, color: Colors.white24),
        ),
        busy: false,
        onCapture: () {},
        onClose: () {},
      ),
      '3-check-in': ResultScreen(result: previewResult(AttendanceAction.checkIn), location: previewLocation, onDone: () {}),
    };
    for (final entry in screens.entries) {
      await tester.pumpWidget(MaterialApp(debugShowCheckedModeBanner: false, theme: facePointTheme(), home: entry.value));
      await tester.pump(const Duration(milliseconds: 100));
      await expectLater(find.byType(MaterialApp), matchesGoldenFile('../docs/screens/${entry.key}.png'));
      await tester.pumpWidget(const SizedBox());
    }
  }, skip: !wanted);
}
