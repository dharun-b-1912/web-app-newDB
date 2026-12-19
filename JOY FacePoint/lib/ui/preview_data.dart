import '../core/services/identity_check.dart';
import 'dart:convert';
import 'dart:typed_data';

import 'package:flutter/material.dart';

import '../core/services/camera_check.dart';
import '../core/services/enrollment_service.dart';
import 'face_capture_screen.dart';
import '../core/services/registration_service.dart';
import '../core/services/setup_service.dart';
// Sample data for preview mode and screenshots only. Production screens never read this file.
import '../core/models/terminal_models.dart';

const previewOrganization = 'Sample Factory';
const previewLocation = 'Main Plant, Gate 01';
const previewShift = '09:00 AM - 06:00 PM';
final previewNow = DateTime(2026, 5, 1, 9, 2);

const VerifiedPerson previewPerson =
    (name: 'Sample Asha', code: 'SAMPLE-101', shift: previewShift, earlier: null, remaining: Duration(seconds: 30));

final _previewLateAt = DateTime(2026, 5, 1, 9, 18);
final _previewEarlyAt = DateTime(2026, 5, 1, 17, 12);

ScanResult previewResult(AttendanceAction action, {bool offline = false, bool late = false, bool early = false}) => ScanResult(
      action: action,
      status: offline ? SyncStatus.pending : SyncStatus.synced,
      message: 'Preview only: nothing was recorded',
      at: switch (action) {
        AttendanceAction.checkIn => late ? _previewLateAt : previewNow,
        AttendanceAction.checkOut => early ? _previewEarlyAt : DateTime(2026, 5, 1, 18, 8),
        AttendanceAction.breakStart => DateTime(2026, 5, 1, 11),
        AttendanceAction.breakEnd => DateTime(2026, 5, 1, 11, 30),
      },
      confirmation: offline
          ? null
          : switch (action) {
              AttendanceAction.checkIn => late
                  ? PunchConfirmation(
                      reference: 'PREVIEW-0000', recordedAt: _previewLateAt, status: 'LATE', lateMinutes: 18, shiftCode: 'SAMPLE')
                  : PunchConfirmation(
                      reference: 'PREVIEW-0000', recordedAt: previewNow, status: 'PRESENT', lateMinutes: 0, shiftCode: 'SAMPLE'),
              AttendanceAction.checkOut => PunchConfirmation(
                  reference: 'PREVIEW-0000',
                  recordedAt: early ? _previewEarlyAt : DateTime(2026, 5, 1, 18, 8),
                  status: 'PRESENT',
                  workedMinutes: early ? 498 : 546,
                  earlyExitMinutes: early ? 48 : null),
              AttendanceAction.breakStart => PunchConfirmation(
                  reference: 'PREVIEW-0000', recordedAt: DateTime(2026, 5, 1, 11), breakType: 'Lunch'),
              AttendanceAction.breakEnd => PunchConfirmation(
                  reference: 'PREVIEW-0000',
                  recordedAt: DateTime(2026, 5, 1, 11, 30),
                  breakStartedAt: DateTime(2026, 5, 1, 11),
                  durationMinutes: 30,
                  exceededLimit: false,
                  workState: 'WORKING',
                  breakType: 'Lunch'),
            },
      name: 'Ramesh Kumar',
      code: 'EMP10234',
      department: 'Production - Line A',
      shift: previewShift,
      extra: switch (action) {
        AttendanceAction.checkIn => const [],
        AttendanceAction.checkOut => const [('Total work', '09 hrs 06 mins')],
        AttendanceAction.breakStart => const [('Break type', 'Lunch break')],
        AttendanceAction.breakEnd => const [('Break duration', '30 minutes')],
      },
    );

/// Screen 05 in preview. Not a real terminal.
Registration previewRegistration({required bool assigned}) => (
      terminalId: 'preview-0001',
      organizationName: previewOrganization,
      workLocationName: previewLocation,
      serialNumber: 'PREVIEW',
      assigned: assigned,
    );

/// Screen 06 in preview. Not a real factory.
FactoryAssignment previewFactory() => (
      confirmed: (registration: previewRegistration(assigned: false), at: previewNow, offline: false),
      location: readWorkLocation(const {
        'code': 'SAMPLE-01',
        'type': 'FACTORY',
        'address': 'Sample address',
        'city': 'Sample City',
        'country': 'India',
        'geofenceRadiusMeters': 150,
        'isActive': true,
      }),
    );

/// Screen 07 in preview. Not real shifts or policies.
SetupData previewSetup() => (
      factory: previewFactory(),
      setup: const AttendanceSetup({
        'timezone': 'Asia/Kolkata',
        'staff': 12,
        'shifts': [
          {'name': 'Sample General Shift', 'timing': '09:00 AM - 06:00 PM', 'employees': 8},
          {'name': 'Sample Night Shift', 'timing': '10:00 PM - 06:00 AM', 'employees': 4},
        ],
        'policies': [
          {
            'name': 'Sample Attendance Policy',
            'effectiveFrom': '2026-01-01',
            'appliesTo': 'ORGANIZATION',
            'rules': {
              'check_in_rules': {'grace_minutes': 15, 'late_threshold_minutes': 30},
              'overtime_rules': {'enabled': true, 'requires_approval': true},
            },
          },
        ],
      }),
    );

/// Screen 08 in preview: an empty queue.
const SyncState previewSync =
    (online: true, pending: 0, synced: 0, review: 0, rosterAt: null, lastFailure: null, offlineProblem: null);

/// Screens 09 and 10 in preview. Not real people.
const Staff previewStaff = (
  factory: 'Main Plant, Gate 01',
  device: 'PREVIEW',
  assigned: false,
  members: [
    (id: 's1', code: 'SAMPLE-101', name: 'Sample Asha', status: EnrollStatus.enrolled, enrolledAt: null),
    (id: 's2', code: 'SAMPLE-102', name: 'Sample Bala', status: EnrollStatus.pending, enrolledAt: null),
    (id: 's3', code: 'SAMPLE-103', name: 'Sample Chitra', status: EnrollStatus.pending, enrolledAt: null),
  ],
);

/// Screen 10 in preview.
Eligibility previewEligibility(StaffMember member) => (
      enrolled: member.status == EnrollStatus.enrolled,
      department: 'Sample Department',
      designation: 'Sample Designation',
      employmentStatus: 'ACTIVE',
      consentAt: null,
      checkedAt: previewNow,
    );

/// What the server would answer after a successful sample enrollment.
Eligibility previewConfirmation(StaffMember member) => (
      enrolled: true,
      department: 'Sample Department',
      designation: 'Sample Designation',
      employmentStatus: 'ACTIVE',
      consentAt: previewNow,
      checkedAt: previewNow,
    );

const _blank = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

/// Screen 12 in preview: no camera, and a blank square instead of a photo.
class PreviewFaceCamera implements FaceCamera {
  @override
  Future<CameraStatus> open() async => CameraStatus.ready;

  @override
  Widget preview() => const AspectRatio(
        aspectRatio: 3 / 4,
        child: ColoredBox(color: Colors.black26, child: Center(child: Icon(Icons.videocam_off, color: Colors.white54))),
      );

  @override
  Future<Uint8List> capture() async => base64Decode(_blank);

  @override
  Future<void> close() async {}
}

/// A blank square standing in for a photo.
FaceCapture previewCapture() => (
      embedding: const [1.0],
      modelVersion: 'sample',
      photo: base64Decode(_blank),
      takenAt: previewNow,
    );

Future<Map<String, dynamic>> previewEvaluation(Uint8List _) async =>
    {'faceCount': 1, 'qualityOk': true, 'livenessScore': 1.0, 'embedding': [1.0], 'modelVersion': 'sample'};
