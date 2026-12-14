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
