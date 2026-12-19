# JOY FacePoint: enrollment and scoped roster sync

Date: 2026-12-14. Status: waiting for your review.

## Intent

Replace the three fake roster templates with real 128-D SFace enrollment, synced through JOY PeopleHR and limited to one organization and work location, so that pilot matches and punches can be trusted.

## Goals
- Enroll at the terminal: front, left and right captures, duplicate check, recorded consent.
- Every terminal at a location gets the same roster, and it works offline.
- Punches reach the right employee with the right direction.

## Non-goals (later phases)
Geofence, Wi-Fi/BLE/NFC evidence, clock drift, device-owner kiosk, the FAR/FRR/APCER/BPCER harness, model benchmarking, break punches on the server.

## Constraints
- Do not modify `face-attend-verify`, `face_attend` or `biometric-punch-ingestion`.
- MIT / Apache 2.0 models only.
- No deploy, remote migration or remote data write without your explicit yes.

## Approaches
| Approach | Trade-off |
|---|---|
| **Server sync (picked by you)** | One enrollment serves every terminal. Needs a new function and migration. |
| Terminal only first | No backend change. Every terminal enrolls everyone again. |

## Part 1: fixes that come first
1. **SFace input:** raw 0-255 RGB (the model subtracts and scales itself), after 5-point alignment to 112x112.
2. **YuNet:** 640x640 input with letterboxing; also decode the 5 landmarks. Confirm shapes on a device.
3. **Remove** the "Verify Face & Record" button, its target dropdown, `runScopedVerificationAndRecord` and the hardcoded roster.
4. **Punch direction:** send `IN` / `OUT`. Break punches stay pending with the note "server does not support breaks".
5. **Sync honesty:** never mark an event synced unless the server accepted it.

## Part 2: server
One new migration with two tables. RLS is on with no client policies, so only the function can read them.
- `facepoint_terminals`: biometric device, organization, work location, token hash, admin PIN salted hash, failed PIN count, revoked time.
- `facepoint_templates`: organization, employee, three embeddings encrypted with a function secret (AES-GCM), model version, consent time and notice hash, enrolling terminal, revoked time. One active row per employee.

One new function, `facepoint-roster`. It takes the organization and location from the terminal row, never from the request. Every call needs the terminal token.
- **roster:** active employees assigned to the location (`employee_work_location_assignments`, currently effective) who have a template, with code, name, shift and punch PIN. Excludes revoked templates and withdrawn FaceAttend consent.
- **enroll** (also needs the admin PIN; 5 wrong PINs lock enrollment): checks the employee is in scope, consent was given and no other employee in the organization matches, then stores the template.
- **revoke** (admin PIN): revokes a template.

**Punch PIN:** the existing punch function finds employees through `biometric_device_users`. Enrollment reuses the employee's existing PIN there. If there is none, it adds one equal to the employee code, and refuses if another employee holds it. This is the only write to an existing table.

**Provisioning:** a documented SQL snippet registers a terminal. No admin screen.

## Part 3: terminal
- **Enrollment screen:** admin PIN, pick an assigned employee, show the consent notice, three guided captures. Each must pass quality, single-face and liveness, and the three must match each other. Online only.
- **Sync:** full roster replace at start, on reconnect and on the Sync button. This also applies removals.
- **Cache:** AES-GCM with an Android Keystore key in Kotlin, no new dependency. Matching stops if the roster is over 7 days old.
- **Matching:** best of the three templates per employee. Accept at 0.45 or more and at least 0.05 above the next employee. Both numbers are unvalidated until the pilot. Mode B searches only the assigned employee.
- A new error state for each refusal: not enrolled, roster expired, not credentialed.

## Errors
- Roster fetch fails: keep the cached roster and show its age.
- Token rejected or terminal revoked: delete the cached templates.
- Enrollment fails: nothing is stored locally; show the server's reason.

## Testing
- Dart tests: matcher (threshold, margin, expiry) and punch payload mapping.
- Deno tests: function auth, scoping, PIN lock, duplicate and PIN collision.
- `flutter analyze`, `flutter test`, debug build.
- **Needs a physical Android phone:** YuNet decoding, alignment, liveness class index and preprocessing. Recognition is not trustworthy until this passes.

## Known limits
- The punch function drops a second punch within 60 seconds for the same person, even in the other direction.
- It does not verify the device token (separate task).
- A revocation reaches an offline terminal only at its next sync.

## My calls to check
The 0.45 / 0.05 thresholds, the 7-day expiry, server-side encryption, the 5-try PIN lock, separate FacePoint consent (FaceAttend's table is only read), and SQL-only provisioning.
