# FacePoint Enrollment and Roster Sync Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Real 128-D SFace enrollment, synced through JOY PeopleHR and scoped to one organization and work location.

**Architecture:** A new `facepoint-roster` Edge Function owns two new tables and is the only path to templates. The terminal keeps an encrypted roster cache and matches locally. Punches still go to the unchanged `biometric-punch-ingestion`.

**Tech Stack:** Flutter, Kotlin (ONNX Runtime, LiteRT, Android Keystore), Supabase Edge Function (TypeScript), Postgres. Tests: `flutter test`, JUnit 4, `node --test` (Node 24; Deno is not installed).

**Spec:** `docs/superpowers/specs/2026-12-14-facepoint-enrollment-roster-sync-design.md`

## Global Constraints
- Paths starting `supabase/` are relative to `D:\web-app (2)\Joy PeopleHR`; all others to `JOY FacePoint` inside it.
- Do not modify `face-attend-verify`, `flutter_app/lib/features/face_attend` or `biometric-punch-ingestion`.
- No new runtime dependency. JUnit is test-only.
- No deploy, remote migration or remote write without the user's explicit yes.
- Commit by path only (the repo has many unrelated pending deletions). Never push.
- Match: score >= 0.45 and >= 0.05 above the next employee. Duplicate or same-person: >= 0.363. Liveness >= 0.80. Roster expires after 7 days. PIN locks after 5 failures.
- `modelVersion` = `yunet2023mar+sface2021dec-aligned+minifasnetv2`.

## Review Focus
1. A second punch within 60 seconds: shown as ignored by the server, never as synced (Task 3).
2. Phone clock moved backwards: the roster counts as expired (Task 4).
3. The cached roster cannot be decrypted: delete and refetch, no crash (Task 6).
4. Re-enrolling an employee replaces the template, never adds a second active one (Task 5).
5. Empty roster: "No one is enrolled on this terminal", not "unknown identity" (Task 4).

---

### Task 1: Baseline and live schema check (gate)

**Files:** Create `docs/superpowers/notes/live-schema.md`

- [ ] **Step 1:** `git switch -c feat/facepoint-enrollment`, then `git add -- "JOY FacePoint"` and commit "chore(facepoint): baseline scaffold". First check `git diff --cached --name-only` has no `build/`, `local.properties` or secrets.
- [ ] **Step 2:** With the user's yes, run this read-only query (they can run it in the Supabase SQL editor) and record the result in the note:

```sql
select table_name, column_name, data_type from information_schema.columns
where table_schema='public' and table_name in ('organizations','employees','biometric_devices','biometric_device_users','work_locations','employee_work_location_assignments','shift_rosters','faceattend_consents')
order by 1, ordinal_position;
```

- [ ] **Step 3:** Stop and ask the user if `biometric_device_users.mapped_employee_id` is missing. No migration in the repo creates it, yet the punch function selects it; without it no punch is linked to an employee. Also adjust Task 5's column types to the real ones.
- [ ] **Step 4:** Commit the note.

### Task 2: Correct the native recognition pipeline

**Files:**
- Create: `android/app/src/main/kotlin/com/joypeoplehr/joy_facepoint/FaceGeometry.kt`, `android/app/src/test/kotlin/com/joypeoplehr/joy_facepoint/FaceGeometryTest.kt`
- Modify: `BiometricInferenceEngine.kt`, `android/app/build.gradle.kts` (`testImplementation("junit:junit:4.13.2")`)

**Interfaces — Produces:** `FaceGeometry` (no Android imports):
- `data class Point(val x: Float, val y: Float)`
- `letterbox(w: Int, h: Int, size: Int = 640): Letterbox(scale: Float, padX: Float, padY: Float)` with `toSource(p: Point): Point`
- `similarityTransform(src: List<Point>, dst: List<Point>): FloatArray` — 9 values, row-major, for `Matrix.setValues`
- `SFACE_TEMPLATE` = (38.2946,51.6963) (73.5318,51.5014) (56.0252,71.7366) (41.5493,92.3655) (70.7299,92.2041)

`evaluateFrame` keeps its return shape.

- [ ] **Step 1: Failing tests**

```kotlin
@Test fun letterboxMapsBack() {
    val l = FaceGeometry.letterbox(480, 720)
    val p = l.toSource(Point(l.padX + 240 * l.scale, l.padY + 360 * l.scale))
    assertEquals(240f, p.x, 0.5f); assertEquals(360f, p.y, 0.5f)
}
@Test fun transformRecoversRotationScaleShift() {
    val t = FaceGeometry.SFACE_TEMPLATE
    val src = t.map { Point(-2f * it.y + 300f, 2f * it.x + 40f) } // 90 deg, x2, shifted
    val m = FaceGeometry.similarityTransform(src, t)
    src.zip(t).forEach { (s, d) ->
        assertEquals(d.x, m[0] * s.x + m[1] * s.y + m[2], 0.01f)
        assertEquals(d.y, m[3] * s.x + m[4] * s.y + m[5], 0.01f)
    }
}
```

- [ ] **Step 2:** `cd android; ./gradlew testDebugUnitTest` — fails: unresolved `FaceGeometry`.
- [ ] **Step 3:** Implement. Least-squares similarity (closed form, no reflection). In the engine: YuNet input 640x640 letterboxed BGR 0-255; decode `kps_8/16/32` as `(kps + cell) * stride`; NMS at IoU 0.3 so a second face is counted (today only the best box is kept, so the one-face rule never fires). SFace: warp with the transform to 112x112, feed **RGB 0-255, no subtraction or scaling**.
- [ ] **Step 4:** Read the liveness model card (URL in `MODEL_MANIFEST.json`) and make crop scale, channel order, value range and "real" class index match it. Quote what it says in a comment.
- [ ] **Step 5:** Tests pass; `flutter build apk --debug` succeeds. Commit.

### Task 3: Honest punches, no fake path

**Files:**
- Create: `lib/core/services/punch_payload.dart`, `test/punch_payload_test.dart`
- Modify: `terminal_controller.dart`, `offline_queue_service.dart`, `terminal_models.dart`, `main.dart`

**Interfaces — Produces:**
- `String? punchDirection(AttendanceAction a)` — `IN`, `OUT`, null for breaks
- `({SyncStatus status, String note}) syncOutcome(int httpStatus, Map<String, dynamic> body)`
- `OfflineAttendanceEvent.punchPin` (queue DB version 2, column `punch_pin`)

- [ ] **Step 1: Failing tests**

```dart
expect(punchDirection(AttendanceAction.checkOut), 'OUT');
expect(punchDirection(AttendanceAction.breakStart), isNull);
expect(syncOutcome(201, {'status': 'SUCCESS', 'employee_id': 'e1'}).status, SyncStatus.synced);
expect(syncOutcome(201, {'status': 'SUCCESS', 'employee_id': null}).status, SyncStatus.flagged);
expect(syncOutcome(200, {'status': 'DEDUPLICATED'}).status, SyncStatus.flagged);
expect(syncOutcome(500, {}).status, SyncStatus.pending);
```

- [ ] **Step 2:** `flutter test test/punch_payload_test.dart` — fails.
- [ ] **Step 3:** Implement and use in the controller. Delete `runScopedVerificationAndRecord`, the hardcoded roster, the dropdown and the button that call them. Never mark synced without a server answer. Breaks stay pending: "server does not support breaks". Queue upgrade marks all version 1 rows flagged "prototype record, never sent".
- [ ] **Step 4:** `flutter analyze`, `flutter test` pass. Commit.

### Task 4: Matcher

**Files:** Create `lib/core/services/face_matcher.dart`, `test/face_matcher_test.dart`; modify `terminal_models.dart`

**Interfaces — Produces:**
- `ScopedEmployeeTemplate{employeeId, employeeCode, displayName, punchPin, shiftName, shiftTiming, modelVersion, List<List<double>> embeddings}` with `fromJson`/`toJson`
- `MatchResult matchFace(List<double> probe, List<ScopedEmployeeTemplate> pool)` → `{ScopedEmployeeTemplate? employee, double score, String? refusal}`
- `bool rosterExpired(DateTime fetchedAt, DateTime now)`
- `double cosine(List<double> a, List<double> b)` (replaces the channel call; delete it on both sides)

- [ ] **Step 1: Failing tests**, using 2-D unit vectors `v(deg)` and `emp(id, [vectors])` helpers:

```dart
expect(matchFace(v(0), [emp('a', [v(80), v(10)]), emp('b', [v(70)])]).employee!.employeeId, 'a'); // best of templates
expect(matchFace(v(0), [emp('a', [v(10)]), emp('b', [v(-12)])]).refusal, 'Ambiguous match');
expect(matchFace(v(0), [emp('a', [v(70)])]).refusal, 'Unknown face');
expect(matchFace(v(0), []).refusal, 'No one is enrolled on this terminal');
final t = DateTime.utc(2026, 1, 10);
expect(rosterExpired(t, t.add(const Duration(days: 8))), isTrue);
expect(rosterExpired(t, t.subtract(const Duration(hours: 1))), isTrue);
```

- [ ] **Step 2:** Run, fails. **Step 3:** Implement. **Step 4:** Passes. Commit.

### Task 5: Server

**Files:**
- Create: `supabase/migrations/<next number>_facepoint_terminals_templates.sql`; `supabase/functions/facepoint-roster/{index.ts,handler.ts,logic.ts,handler.test.ts}`; `scripts/provision-terminal.mjs`
- Modify: `supabase/config.toml` (`[functions.facepoint-roster] verify_jwt = false`)

**Interfaces — Produces:** `POST /functions/v1/facepoint-roster`, headers `apikey`, `x-device-token`.
- `{action:'roster'}` → `{organizationId, organizationName, terminalId, serialNumber, workLocationName, assignedEmployeeId, employees: ScopedEmployeeTemplate[], assignable: {employeeId, employeeCode, displayName}[]}`
- `{action:'enroll', adminPin, employeeId, embeddings: number[3][128], modelVersion, consentNoticeHash}` → `{ok:true, punchPin}`
- `{action:'revoke', adminPin, employeeId}` → `{ok:true}`
- Errors `{error: string}`: 401 token, 403 PIN or out of scope, 409 duplicate face or PIN taken, 422 bad templates, 423 locked.
- `handle(body, token, repo: Repo, key: CryptoKey): Promise<{status, body}>`; `Repo` is the only database access, implemented with supabase-js in `index.ts` and in memory in the test.

Tables (types per Task 1; RLS enabled, no policies):
- `facepoint_terminals(id, biometric_device_id, organization_id, work_location_id, assigned_employee_id null, token_hash unique, admin_pin_hash, failed_pin_count default 0, revoked_at)`
- `facepoint_templates(id, organization_id, employee_id, embeddings_encrypted, model_version, consent_at, consent_notice_hash, enrolled_terminal_id, revoked_at)`, unique `(organization_id, employee_id) where revoked_at is null`

Token stored as SHA-256 hex; PIN as PBKDF2-SHA256 (100000 iterations) `salt:hash`; embeddings AES-GCM with secret `FACEPOINT_TEMPLATE_KEY` (base64, 32 bytes). Shift text comes from today's (Asia/Kolkata) `shift_rosters` row, else "Not rostered".

- [ ] **Step 1: Failing tests** (`node:test`), one each asserting the status:
  - wrong or revoked token → 401
  - roster holds only currently assigned employees of this terminal's org and location; request fields cannot widen it
  - revoked template and withdrawn consent are absent
  - 5 wrong PINs then the right one → 423
  - employee outside the location → 403
  - same face under another employee → 409
  - PIN equal to the employee code held by another employee → 409
  - wrong shape or non-unit vector → 422
  - enrolling twice leaves one active row
  - stored embeddings are not readable JSON
- [ ] **Step 2:** `node --test supabase/functions/facepoint-roster/handler.test.ts` — fails.
- [ ] **Step 3:** Implement. `provision-terminal.mjs` takes `--device --org --location [--assigned]`, reads the PIN from env `FACEPOINT_ADMIN_PIN`, and prints the insert SQL and the new token once. It connects to nothing.
- [ ] **Step 4:** Tests pass. Type-check `index.ts` with `npx deno check` only after the user agrees to the download. Commit.

### Task 6: Terminal roster cache and sync

**Files:**
- Create: `android/app/src/main/kotlin/com/joypeoplehr/joy_facepoint/TemplateVault.kt`, `lib/core/services/roster_service.dart`, `test/roster_service_test.dart`
- Modify: `MainActivity.kt` (channel methods `seal`/`open`), `native_biometric_bridge.dart`, `terminal_controller.dart`, `terminal_models.dart`, `main.dart`, `test/widget_test.dart`

**Interfaces — Consumes:** Task 4 types, Task 5 `roster`. **Produces:** `RosterService(http.Client, seal, open, File cache)` with `Future<Roster?> load()`, `Future<Roster?> refresh()`, `Future<Map<String, dynamic>> call(Map<String, dynamic> body)`; `Roster{config fields, fetchedAt, employees, assignable}`.

- [ ] **Step 1: Failing tests** with `MockClient` and fake seal/open: refresh then load round-trips and replaces the old list; 500 keeps the cache; 401 deletes it; `open` throwing deletes it and returns null.
- [ ] **Step 2:** Run, fails. **Step 3:** Implement. Vault: AES-256-GCM key in `AndroidKeyStore`, output IV + ciphertext; set `android:allowBackup="false"`. Controller: config and mode come from the roster (remove the mode toggle); refresh at start, on reconnect and on Sync; refuse to match when expired or without credentials, with the reason on screen.
- [ ] **Step 4:** `flutter analyze`, `flutter test` pass. Commit.

### Task 7: Enrollment screen

**Files:** Create `lib/enrollment_screen.dart`, `test/enrollment_test.dart`; modify `main.dart`

**Interfaces — Produces:** `String? captureProblem(Map<String, dynamic> eval, List<List<double>> previous)` (null = accept).

- [ ] **Step 1: Failing tests:** faceCount 0 or 2 rejected; liveness 0.5 rejected; embedding with cosine < 0.363 to a previous one rejected "Not the same person"; a good frame returns null.
- [ ] **Step 2:** Run, fails. **Step 3:** Implement. Flow: admin PIN → pick from `assignable` → consent notice with a checkbox → captures "Look straight", "Turn slightly left", "Turn slightly right" → `enroll` → refresh roster. Disabled offline. Server errors shown verbatim. A Revoke button for enrolled employees. Consent copy, hashed with SHA-256 into `consentNoticeHash`:

> "I agree that my employer may store a face template made from my photo and use it on attendance terminals to record my attendance. I can ask my employer to delete it at any time."

- [ ] **Step 4:** `flutter analyze`, `flutter test`, `flutter build apk --debug` pass. Commit.

### Task 8: Device check, then deployment (needs the user)

- [ ] **Step 1:** On a physical Android phone confirm: one box and five sensible landmarks; two people give "Multiple faces"; same person scores >= 0.45 and two people < 0.363; a photo on a screen fails liveness. Record scores in `docs/superpowers/notes/device-check.md`. Do not continue to a pilot if any fail.
- [ ] **Step 2:** Ask before each: apply the migration, set `FACEPOINT_TEMPLATE_KEY`, deploy the function, provision a terminal. The user sets secrets and the PIN.
- [ ] **Step 3:** One online and one offline-to-online check-in and check-out; confirm both rows in `attendance_punches` carry the employee id.
- [ ] **Step 4:** Update `CLAUDE_HANDOFF.md`. Commit.
