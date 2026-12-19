import 'dart:convert';

import 'package:crypto/crypto.dart';

import 'roster_service.dart';

/// Only the states the server can tell apart. It has no re-enrollment or failed state.
enum EnrollStatus {
  enrolled('Enrolled'),
  pending('Pending'),
  withdrawn('Consent withdrawn');

  final String label;
  const EnrollStatus(this.label);
}

typedef StaffMember = ({String id, String code, String name, EnrollStatus status, DateTime? enrolledAt});

/// The people of this terminal's site, without any face data.
typedef Staff = ({String factory, String device, bool assigned, List<StaffMember> members});

Staff staffFrom(Roster roster) {
  final enrolled = {for (final e in roster.employees) e.employeeId};
  return (
    factory: roster.workLocationName,
    device: roster.serialNumber,
    assigned: roster.assignedEmployeeId != null,
    members: [
      for (final a in roster.assignable)
        (
          id: a.employeeId,
          code: a.employeeCode,
          name: a.displayName,
          status: a.consentWithdrawn
              ? EnrollStatus.withdrawn
              : enrolled.contains(a.employeeId)
              ? EnrollStatus.enrolled
              : EnrollStatus.pending,
          enrolledAt: a.enrolledAt,
        ),
    ],
  );
}

String initialsOf(String name) =>
    name.trim().split(RegExp(r'\s+')).take(2).map((w) => w.isEmpty ? '' : w[0]).join().toUpperCase();

/// The server's answer about one employee, right before enrolling them.
typedef Eligibility = ({
  bool enrolled,
  String? department,
  String? designation,
  String? employmentStatus,
  DateTime? consentAt,
  DateTime checkedAt,
});

Eligibility eligibilityFrom(Map<String, dynamic> j) => (
  enrolled: j['enrolled'] == true,
  department: j['department'] as String?,
  designation: j['designation'] as String?,
  employmentStatus: j['employmentStatus'] as String?,
  consentAt: DateTime.tryParse(j['consentRecordedAt'] as String? ?? ''),
  checkedAt: DateTime.parse(j['checkedAt'] as String),
);

/// What to tell the administrator when the server refuses.
String enrollmentProblem(RosterException e) => switch (e.status) {
  0 => 'Eligibility could not be confirmed because the server is unavailable.',
  400 || 404 => 'The server does not support this check yet.',
  401 => 'This device is no longer authorized to manage employee enrollment.',
  403 when e.message.contains('consent') => 'Biometric consent has been withdrawn. New enrollment is not permitted.',
  403 when e.message.contains('not assigned') => 'This employee is inactive or not assigned to this factory.',
  >= 500 => 'The server had a problem. Try again.',
  _ => e.message,
};

/// Sends one enrollment. Returns only if the server says it accepted it; sending again replaces, so a retry
/// cannot create a second enrollment.
Future<void> submitEnrollment(
  Future<Map<String, dynamic>> Function(Map<String, dynamic> body) call, {
  required String employeeId,
  required String adminPin,
  required List<List<double>> templates,
  required String modelVersion,
  required String consentNotice,
}) async {
  final answer = await call({
    'action': 'enroll',
    'adminPin': adminPin,
    'employeeId': employeeId,
    'embeddings': templates,
    'modelVersion': modelVersion,
    'consentNoticeHash': sha256.convert(utf8.encode(consentNotice)).toString(),
  });
  if (answer['ok'] != true) throw const RosterException(502, 'The server did not confirm the enrollment.');
}
