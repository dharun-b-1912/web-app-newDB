import 'dart:async';

import 'package:flutter/material.dart';

import 'core/models/terminal_models.dart';
import 'core/services/qr_camera.dart';
import 'core/services/qr_validation.dart';
import 'core/services/registration_service.dart';
import 'core/services/camera_check.dart';
import 'core/services/enrollment_service.dart';
import 'core/services/native_biometric_bridge.dart';
import 'core/services/terminal_controller.dart';
import 'enrollment_screen.dart' show consentNotice;
import 'ui/attendance_success_screen.dart';
import 'ui/admin_pin_dialog.dart';
import 'ui/device_mode_screen.dart';
import 'ui/device_registration_screen.dart';
import 'ui/device_setup_screens.dart';
import 'ui/employee_verification_screen.dart';
import 'ui/enrollment_home_screen.dart';
import 'ui/enrollment_preparation_screen.dart';
import 'ui/enrollment_review_screen.dart';
import 'ui/enrollment_success_screen.dart';
import 'ui/face_capture_screen.dart';
import 'ui/factory_setup_screen.dart';
import 'ui/camera_error_screen.dart';
import 'ui/face_mismatch_screen.dart';
import 'ui/liveness_failed_screen.dart';
import 'ui/identity_screen.dart';
import 'ui/verification_success_screen.dart';
import 'ui/kiosk_home_screen.dart';
import 'ui/live_detection_screen.dart';
import 'ui/liveness_screen.dart';
import 'ui/motion.dart';
import 'ui/qr_scanner_screen.dart';
import 'ui/preview_data.dart';
import 'ui/registration_success_screen.dart';
import 'ui/shift_policy_screen.dart';
import 'ui/sync_review_screen.dart';
import 'ui/theme.dart';
import 'ui/tools_screen.dart';
import 'ui/welcome_screen.dart';

void main() {
  WidgetsFlutterBinding.ensureInitialized();
  runApp(const JoyFacePointApp());
}

typedef VerificationArgs = ({
  StaffMember member,
  String factory,
  Future<Eligibility> Function() verify,
  Future<void> Function(List<FaceCapture> captures) submit,
});

class JoyFacePointApp extends StatefulWidget {
  /// Sample data, clearly labelled, nothing recorded.
  final bool preview;
  const JoyFacePointApp({super.key, this.preview = const bool.fromEnvironment('FACEPOINT_PREVIEW')});

  @override
  State<JoyFacePointApp> createState() => _JoyFacePointAppState();
}

class _JoyFacePointAppState extends State<JoyFacePointApp> {
  final TerminalController _ctrl = TerminalController();

  /// Preview starts on welcome, as a new device does, until setup is finished.
  final ValueNotifier<bool> _entered = ValueNotifier(false);

  @override
  void initState() {
    super.initState();
    // Preview must not touch the real queue, roster or network.
    if (!widget.preview) _ctrl.initialize();
  }

  @override
  void dispose() {
    _ctrl.dispose();
    _entered.dispose();
    super.dispose();
  }

  /// Back to the kiosk; in preview that means leaving the welcome screen.
  void _finishSetup(BuildContext context) {
    _entered.value = true;
    Navigator.of(context).popUntil((route) => route.isFirst);
  }

  /// The employee chosen on screen 09.
  VerificationArgs _selected(BuildContext context) {
    final args = ModalRoute.of(context)!.settings.arguments as VerificationArgs?;
    if (args != null) return args;
    // Only a preview can be opened straight at one of these addresses.
    final member = previewStaff.members[1];
    if (!widget.preview) throw StateError('No employee selected');
    return (
      member: member,
      factory: previewStaff.factory,
      verify: () async => previewEligibility(member),
      submit: (_) async {},
    );
  }

  @override
  Widget build(BuildContext context) => MaterialApp(
        title: 'JOY FacePoint',
        debugShowCheckedModeBanner: false,
        theme: facePointTheme(),
        home: _Kiosk(ctrl: _ctrl, preview: widget.preview, entered: _entered),
        routes: {
          '/kiosk-ready': (context) => _Kiosk(ctrl: _ctrl, preview: widget.preview, entered: _entered, ready: true),
          '/live-face-detection': (context) {
            final action =
                ModalRoute.of(context)!.settings.arguments as AttendanceAction? ?? AttendanceAction.checkIn;
            return LiveDetectionScreen(
              action: action.label,
              location: widget.preview ? previewLocation : _ctrl.config.workLocationName,
              preview: widget.preview,
              camera: DeviceFaceCamera.new,
              detect: NativeBiometricBridge.detectFaces,
              onReady: () => Navigator.of(context).pushReplacementNamed('/liveness-challenge', arguments: action),
              onProblem: (kind) => Navigator.of(context)
                  .pushReplacementNamed('/camera-error', arguments: (action: action, from: '/live-face-detection', kind: kind)),
              onCancel: () => Navigator.of(context).popUntil((route) => route.isFirst),
            );
          },
          '/liveness-challenge': (context) {
            final action =
                ModalRoute.of(context)!.settings.arguments as AttendanceAction? ?? AttendanceAction.checkIn;
            return LivenessScreen(
              action: action.label,
              location: widget.preview ? previewLocation : _ctrl.config.workLocationName,
              preview: widget.preview,
              required: _ctrl.config.livenessRequired,
              threshold: _ctrl.config.livenessThreshold,
              camera: DeviceFaceCamera.new,
              evaluate: NativeBiometricBridge.evaluateFrame,
              onAccepted: (evidence) {
                _ctrl.holdLiveness(evidence);
                Navigator.of(context).pushReplacementNamed('/identity-verification-progress', arguments: action);
              },
              onFailed: () => Navigator.of(context).pushReplacementNamed('/liveness-failed', arguments: action),
              onProblem: (kind) => Navigator.of(context)
                  .pushReplacementNamed('/camera-error', arguments: (action: action, from: '/liveness-challenge', kind: kind)),
              onCancel: () {
                _ctrl.discardVerification();
                Navigator.of(context).popUntil((route) => route.isFirst);
              },
            );
          },
          '/camera-error': (context) {
            final args =
                ModalRoute.of(context)!.settings.arguments as ({AttendanceAction action, String from, CameraErrorKind kind})?;
            final action = args?.action ?? AttendanceAction.checkIn;
            final from = args?.from ?? '/live-face-detection';
            return CameraErrorScreen(
              action: action.label,
              location: widget.preview ? previewLocation : _ctrl.config.workLocationName,
              preview: widget.preview,
              kind: args?.kind ?? CameraErrorKind.permission,
              onRetry: () => Navigator.of(context).pushReplacementNamed(from, arguments: action),
              onSettings: NativeBiometricBridge.openAppSettings,
              onCancel: () {
                _ctrl.discardVerification();
                Navigator.of(context).popUntil((route) => route.isFirst);
              },
            );
          },
          '/liveness-failed': (context) {
            final action =
                ModalRoute.of(context)!.settings.arguments as AttendanceAction? ?? AttendanceAction.checkIn;
            return LivenessFailedScreen(
              action: action.label,
              location: widget.preview ? previewLocation : _ctrl.config.workLocationName,
              preview: widget.preview,
              onRetry: () => Navigator.of(context).pushReplacementNamed('/liveness-challenge', arguments: action),
              onCancel: () {
                _ctrl.discardVerification();
                Navigator.of(context).popUntil((route) => route.isFirst);
              },
            );
          },
          '/identity-verification-progress': (context) {
            final action =
                ModalRoute.of(context)!.settings.arguments as AttendanceAction? ?? AttendanceAction.checkIn;
            return IdentityScreen(
              action: action.label,
              location: widget.preview ? previewLocation : _ctrl.config.workLocationName,
              preview: widget.preview,
              identify: () async => _ctrl.identifyHeld(),
              onAccepted: () =>
                  Navigator.of(context).pushReplacementNamed('/verification-success', arguments: action),
              onMismatch: () => Navigator.of(context).pushReplacementNamed('/face-mismatch', arguments: action),
              onRetry: () =>
                  Navigator.of(context).pushReplacementNamed('/live-face-detection', arguments: action),
              onCancel: () {
                _ctrl.discardVerification();
                Navigator.of(context).popUntil((route) => route.isFirst);
              },
            );
          },
          '/face-mismatch': (context) {
            final action =
                ModalRoute.of(context)!.settings.arguments as AttendanceAction? ?? AttendanceAction.checkIn;
            return FaceMismatchScreen(
              action: action.label,
              location: widget.preview ? previewLocation : _ctrl.config.workLocationName,
              preview: widget.preview,
              onRetry: () => Navigator.of(context).pushReplacementNamed('/live-face-detection', arguments: action),
              onCancel: () {
                _ctrl.discardVerification();
                Navigator.of(context).popUntil((route) => route.isFirst);
              },
            );
          },
          '/verification-success': (context) {
            final action =
                ModalRoute.of(context)!.settings.arguments as AttendanceAction? ?? AttendanceAction.checkIn;
            final location = widget.preview ? previewLocation : _ctrl.config.workLocationName;
            void show(ScanResult result) {
              final route = attendanceRoute(result);
              Navigator.of(context).pushReplacementNamed(route, arguments: result);
            }

            return VerificationSuccessScreen(
              action: action,
              organization: widget.preview ? previewOrganization : _ctrl.config.organizationName,
              location: location,
              terminal: widget.preview ? previewStaff.device : _ctrl.config.serialNumber,
              preview: widget.preview,
              person: widget.preview ? previewPerson : _ctrl.verifiedPerson(DateTime.now()),
              record: () async => widget.preview ? previewResult(action) : _ctrl.recordIdentified(action),
              onRecorded: show,
              onPreviewOffline: () => show(previewResult(action, offline: true)),
              onRetry: () => Navigator.of(context).pushReplacementNamed('/live-face-detection', arguments: action),
              onCancel: () {
                _ctrl.discardVerification();
                Navigator.of(context).popUntil((route) => route.isFirst);
              },
            );
          },
          // [flagged]: the preview sample is the late or early variant of the result.
          for (final (route, action, flagged) in const [
            ('/check-in-success', AttendanceAction.checkIn, false),
            ('/late-arrival', AttendanceAction.checkIn, true),
            ('/check-out-success', AttendanceAction.checkOut, false),
            ('/early-departure', AttendanceAction.checkOut, true),
            ('/break-started', AttendanceAction.breakStart, false),
            ('/break-ended', AttendanceAction.breakEnd, false),
          ])
            route: (context) => AttendanceSuccessScreen(
                  action: action,
                  result: ModalRoute.of(context)!.settings.arguments as ScanResult? ??
                      (widget.preview ? previewResult(action, late: flagged && action == AttendanceAction.checkIn, early: flagged && action == AttendanceAction.checkOut) : null),
                  organization: widget.preview ? previewOrganization : _ctrl.config.organizationName,
                  location: widget.preview ? previewLocation : _ctrl.config.workLocationName,
                  terminal: widget.preview ? previewStaff.device : _ctrl.config.serialNumber,
                  preview: widget.preview,
                  onDone: () => Navigator.of(context).popUntil((route) => route.isFirst),
                  onRetry: () => Navigator.of(context).pushReplacementNamed('/live-face-detection', arguments: action),
                ),
          '/device-mode-selection': (context) => DeviceModeScreen(
                onContinue: (mode) async {
                  await Navigator.of(context).pushNamed('/device-registration', arguments: mode.value);
                },
              ),
          '/device-registration': (context) {
            final mode = DeviceMode.parse(ModalRoute.of(context)?.settings.arguments);
            return DeviceRegistrationScreen(
              mode: mode,
              register: (key) => _ctrl.register(key, mode!),
              preview: widget.preview,
              device: _ctrl.deviceIntegrity,
              onQr: () => Navigator.of(context).pushNamed('/qr-registration', arguments: mode?.value),
              sample: widget.preview ? previewRegistration(assigned: mode == DeviceMode.assignedDevice) : null,
              // Nothing before it stays on the stack, so back cannot register again.
              onRegistered: (registration) => Navigator.of(context).pushNamedAndRemoveUntil(
                '/device-registration-success',
                (route) => route.isFirst,
                arguments: (registration: registration, at: DateTime.now().toUtc(), offline: false),
              ),
            );
          },
          '/device-registration-success': (context) {
            final argument = ModalRoute.of(context)?.settings.arguments;
            return RegistrationSuccessScreen(
              known: argument is Confirmed ? argument : null,
              status: _ctrl.currentRegistration,
              preview: widget.preview,
              onContinue: () => Navigator.of(context).pushNamed('/factory-setup'),
              onBackToSetup: () => Navigator.of(context).popUntil((route) => route.isFirst),
            );
          },
          '/factory-setup': (context) => FactorySetupScreen(
                load: widget.preview ? () async => previewFactory() : _ctrl.currentFactory,
                preview: widget.preview,
                onContinue: () => Navigator.of(context).pushNamed('/shift-policy-setup'),
                onLater: () => _finishSetup(context),
              ),
          '/shift-policy-setup': (context) => ShiftPolicyScreen(
                load: widget.preview ? () async => previewSetup() : _ctrl.currentSetup,
                preview: widget.preview,
                onContinue: () => Navigator.of(context).pushNamed('/sync-settings-review'),
                onLater: () => _finishSetup(context),
              ),
          '/sync-settings-review': (context) => SyncReviewScreen(
                factory: widget.preview ? () async => previewFactory() : _ctrl.currentFactory,
                check: widget.preview ? () async => previewSetup() : _ctrl.currentSetup,
                changes: _ctrl,
                sync: widget.preview ? () => previewSync : () => _ctrl.syncSummary,
                syncNow: widget.preview ? () async => 'Preview: nothing was sent.' : _ctrl.syncNow,
                preview: widget.preview,
                onViewFactory: () => Navigator.of(context).popUntil(ModalRoute.withName('/factory-setup')),
                onViewShifts: () => Navigator.of(context).popUntil(ModalRoute.withName('/shift-policy-setup')),
                onContinue: () => Navigator.of(context).pushNamed('/enrollment-home'),
                onExit: () => _finishSetup(context),
              ),
          '/enrollment-home': (context) => EnrollmentHomeScreen(
                load: widget.preview ? () async => previewStaff : _ctrl.currentStaff,
                cached: widget.preview ? () => previewStaff : () => _ctrl.cachedStaff,
                check: widget.preview
                    ? (member, _) async => member.status == EnrollStatus.enrolled
                    : (member, pin) async => (await _ctrl.checkEligibility(member.id, pin)).enrolled,
                preview: widget.preview,
                onSelected: (member, pin) => Navigator.of(context).pushNamed('/employee-verification', arguments: (
                  member: member,
                  factory: widget.preview ? previewStaff.factory : _ctrl.cachedStaff?.factory ?? '',
                  verify: widget.preview
                      ? () async => previewEligibility(member)
                      : () => _ctrl.checkEligibility(member.id, pin),
                  submit: widget.preview
                      ? (_) async {}
                      : (captures) => submitEnrollment(
                            _ctrl.callRoster,
                            employeeId: member.id,
                            adminPin: pin,
                            templates: [for (final c in captures) c.embedding],
                            modelVersion: captures.first.modelVersion,
                            consentNotice: consentNotice,
                          ),
                )),
                onDone: () => _finishSetup(context),
              ),
          '/employee-verification': (context) {
            final args = _selected(context);
            return EmployeeVerificationScreen(
              member: args.member,
              factory: args.factory,
              verify: args.verify,
              preview: widget.preview,
              onContinue: () => Navigator.of(context).pushNamed('/enrollment-preparation', arguments: args),
              onDone: () => _finishSetup(context),
            );
          },
          '/enrollment-preparation': (context) {
            final args = _selected(context);
            return EnrollmentPreparationScreen(
              member: args.member,
              factory: args.factory,
              verify: args.verify,
              checkCamera: widget.preview ? () async => CameraStatus.ready : checkFrontCamera,
              preview: widget.preview,
              onStart: () => Navigator.of(context).pushNamed('/front-face-capture', arguments: args),
              onDone: () => _finishSetup(context),
            );
          },
          '/front-face-capture': (context) {
            final args = _selected(context);
            return FaceCaptureScreen(
              member: args.member,
              camera: widget.preview ? PreviewFaceCamera.new : DeviceFaceCamera.new,
              evaluate: widget.preview ? previewEvaluation : NativeBiometricBridge.evaluateFrame,
              verify: args.verify,
              preview: widget.preview,
              onDone: (captures) => Navigator.of(context)
                  .pushNamed('/multi-angle-face-capture', arguments: (selected: args, front: captures.single)),
            );
          },
          '/multi-angle-face-capture': (context) {
            final passed =
                ModalRoute.of(context)!.settings.arguments as ({VerificationArgs selected, FaceCapture front})?;
            // Without screen 12's result only a preview gets through _selected.
            final args = passed?.selected ?? _selected(context);
            return FaceCaptureScreen(
              member: args.member,
              front: passed?.front ?? previewCapture(),
              camera: widget.preview ? PreviewFaceCamera.new : DeviceFaceCamera.new,
              evaluate: widget.preview ? previewEvaluation : NativeBiometricBridge.evaluateFrame,
              verify: args.verify,
              preview: widget.preview,
              onDone: (captures) => Navigator.of(context)
                  .pushNamed('/enrollment-review', arguments: (selected: args, captures: captures)),
            );
          },
          '/enrollment-review': (context) {
            final passed = ModalRoute.of(context)!.settings.arguments
                as ({VerificationArgs selected, List<FaceCapture> captures})?;
            final args = passed?.selected ?? _selected(context);
            return EnrollmentReviewScreen(
              member: args.member,
              factory: args.factory,
              organization: widget.preview ? 'Sample Organization' : _ctrl.config.organizationName,
              captures: passed?.captures ?? [previewCapture(), previewCapture(), previewCapture()],
              verify: args.verify,
              submit: args.submit,
              preview: widget.preview,
              // Drops the capture screens, their photos and any way to submit twice.
              onSubmitted: () => Navigator.of(context)
                  .pushNamedAndRemoveUntil('/enrollment-success', (route) => route.isFirst, arguments: args),
              onDone: () => _finishSetup(context),
            );
          },
          '/enrollment-success': (context) {
            final args = _selected(context);
            return EnrollmentSuccessScreen(
              member: args.member,
              factory: args.factory,
              organization: widget.preview ? 'Sample Organization' : _ctrl.config.organizationName,
              device: widget.preview ? previewStaff.device : _ctrl.cachedStaff?.device ?? '',
              verify: widget.preview ? () async => previewConfirmation(args.member) : args.verify,
              preview: widget.preview,
              // A new list, so it loads the server's current statuses.
              onHome: () => Navigator.of(context).pushNamedAndRemoveUntil('/enrollment-home', (route) => route.isFirst),
              onDone: () => _finishSetup(context),
            );
          },
          '/qr-registration': (context) => QrScannerScreen(
                mode: DeviceMode.parse(ModalRoute.of(context)?.settings.arguments),
                camera: DeviceQrCamera.new,
                validate: pendingValidator,
                preview: widget.preview,
              ),
          '/verify-device': (_) => VerifyDeviceScreen(ctrl: _ctrl, preview: widget.preview),
        },
      );
}

class _Kiosk extends StatefulWidget {
  final TerminalController ctrl;
  final bool preview;
  final ValueNotifier<bool> entered;
  /// Preview only: skip the welcome screen.
  final bool ready;
  const _Kiosk({required this.ctrl, required this.preview, required this.entered, this.ready = false});

  @override
  State<_Kiosk> createState() => _KioskState();
}

class _KioskState extends State<_Kiosk> {
  late final Timer _clock;
  CameraStatus? _noCamera;

  @override
  void initState() {
    super.initState();
    _clock = Timer.periodic(const Duration(seconds: 10), (_) => setState(() {}));
    if (!widget.preview) {
      missingFrontCamera().then((status) {
        if (mounted && status != null) setState(() => _noCamera = status);
      });
    }
  }

  @override
  void dispose() {
    _clock.cancel();
    super.dispose();
  }

  void _push(Widget page) => Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => page));

  @override
  Widget build(BuildContext context) => ListenableBuilder(
        listenable: Listenable.merge([widget.ctrl, widget.entered]),
        builder: (context, _) => AnimatedSwitcher(
          duration: reducedMotion(context) ? Duration.zero : const Duration(milliseconds: 300),
          child: _root(context),
        ),
      );

  DeviceStatus _status(TerminalController c) {
    if (widget.preview) return DeviceStatus.notRegistered;
    if (!c.loaded) return DeviceStatus.checking;
    if (c.keyRejected) return DeviceStatus.registrationRequired;
    return c.startFailed ? DeviceStatus.unableToVerify : DeviceStatus.notRegistered;
  }

  Future<void> _startSetup() async {
    await Navigator.of(context).pushNamed('/device-mode-selection');
  }

  Widget _root(BuildContext context) {
          final c = widget.ctrl;
          final preview = widget.preview;
          if (preview ? !widget.entered.value && !widget.ready : c.needsKey) {
            return WelcomeScreen(
              status: _status(c),
              online: preview || !c.loaded || c.isOnline,
              preview: preview,
              onStartSetup: _startSetup,
              onVerifyDevice: () => Navigator.of(context).pushNamed('/verify-device'),
              onSettings: () => _push(ToolsScreen(ctrl: c)),
            );
          }
          final now = DateTime.now();
          final location = preview ? previewLocation : c.config.workLocationName;
          return KioskHomeScreen(
            organization: preview ? previewOrganization : c.config.organizationName,
            location: location,
            terminal: preview ? previewStaff.device : c.config.serialNumber,
            online: c.isOnline,
            serverReachable: preview ? true : c.serverReachable,
            lastSync: preview ? now : c.roster?.fetchedAt,
            now: now,
            pendingCount: c.pendingCount,
            problem: preview
                ? null
                : c.roster != null && c.config.workLocationName.isEmpty
                    ? 'This kiosk has not been assigned to a factory.'
                    : c.rosterProblem,
            camera: _noCamera,
            preview: preview,
            breaksEnabled: preview,
            checkCamera: preview ? () async => CameraStatus.ready : checkFrontCamera,
            onStart: (action) => Navigator.of(context).pushNamed('/live-face-detection', arguments: action),
            // Preview has no server, so any PIN opens it there.
            onAdmin: () async {
              if (await askAdminPin(context, preview ? (_) async {} : c.unlockAdmin) && mounted) {
                _push(ToolsScreen(ctrl: c));
              }
            },
          );
  }
}
