import 'dart:math';

import 'package:flutter_test/flutter_test.dart';
import 'package:joy_facepoint/core/models/terminal_models.dart';
import 'package:joy_facepoint/core/services/face_matcher.dart';

List<double> v(double degrees) => [cos(degrees * pi / 180), sin(degrees * pi / 180)];

ScopedEmployeeTemplate emp(String id, List<List<double>> embeddings) => ScopedEmployeeTemplate(
      employeeId: id,
      employeeCode: id,
      displayName: id,
      punchPin: id,
      shiftName: 'Not rostered',
      shiftTiming: '',
      modelVersion: 'test',
      embeddings: embeddings,
    );

void main() {
  test('uses each employee\'s best template', () {
    final r = matchFace(v(0), [emp('a', [v(80), v(10)]), emp('b', [v(70)])]);
    expect(r.employee!.employeeId, 'a');
    expect(r.refusal, isNull);
  });

  test('refuses two employees who score almost the same', () {
    final r = matchFace(v(0), [emp('a', [v(10)]), emp('b', [v(-12)])]);
    expect(r.refusal, 'Ambiguous match');
    expect(r.employee, isNull);
  });

  test('refuses an unknown face and an empty roster differently', () {
    expect(matchFace(v(0), [emp('a', [v(70)])]).refusal, 'Unknown face');
    expect(matchFace(v(0), []).refusal, 'No one is enrolled on this terminal');
  });

  test('a roster expires after 7 days or when the clock moved back', () {
    final t = DateTime.utc(2026, 1, 10);
    expect(rosterExpired(t, t.add(const Duration(days: 6))), isFalse);
    expect(rosterExpired(t, t.add(const Duration(days: 8))), isTrue);
    expect(rosterExpired(t, t.subtract(const Duration(hours: 1))), isTrue);
  });

  test('winding the clock back is noticed even after the fetch time', () {
    final seen = DateTime.utc(2026, 1, 15);
    final fetched = DateTime.utc(2026, 1, 10);
    expect(rosterExpired(fetched, DateTime.utc(2026, 1, 12), seen), isTrue);
    expect(rosterExpired(fetched, seen.subtract(const Duration(minutes: 2)), seen), isFalse);
  });

  test('templates survive a JSON round trip', () {
    final back = ScopedEmployeeTemplate.fromJson(emp('a', [v(10)]).toJson());
    expect(back.employeeId, 'a');
    expect(back.embeddings.single, v(10));
  });
}
