# FacePoint project audit (2026-12-14)

## App today (`JOY FacePoint`)
| Area | What exists |
|---|---|
| Entry point | `lib/main.dart`: one `MaterialApp`, 6 bottom tabs, no routes beyond the enrollment push |
| State | `TerminalController` (`ChangeNotifier`). Kept; no new framework |
| Theme | Seed colour only; no tokens, no shared widgets |
| Backend | `facepoint-roster` (new, undeployed) and `biometric-punch-ingestion` over plain HTTP |
| Camera / models | `camera` plugin; YuNet, SFace, MiniFASNetV2 in Kotlin |
| Local data | SQLite punch queue; AES-GCM roster cache |
| Permissions | Camera, internet, network state, fine location (unused) |
| Sign-in | None. Per-terminal token via `--dart-define`; admin PIN for enrollment |

## JOY PeopleHR elsewhere in the repo
`flutter_app` is the employee app (Supabase sign-in, `google_fonts`); the React app in `src` is the admin portal.
The database already has `attendance_policies`, `break_policies`, `attendance_break_events`,
`attendance_regularization_requests`, `holidays` and `biometric_device_health`.
The terminal token can reach none of them: employee and admin data need a signed-in user.

## Support for the requested modules
| Module | Status | What is missing |
|---|---|---|
| 1 Registration and factory setup | Blocked | No registration-code or QR endpoint; terminals are registered by SQL script |
| 2 Enrollment | Implemented, awaiting backend deploy and device test | No employee photo, department or designation in the roster |
| 3 Verification and liveness | Implemented, needs a device test | Passive liveness only; there is no blink or head-turn challenge |
| 4, 5 Check-in, check-out | Implemented, awaiting deploy | Check-out totals come from the server reply only when online |
| 6 Breaks | Not supported by the server | The punch function accepts only IN and OUT |
| 7 Late arrival | Server returns late minutes | Early departure is not computed anywhere |
| 8 Mismatch and retry | Partly | No retry limit or manual fallback |
| 9 Offline and sync | Partly | No clock-drift check or server idempotency by event id |
| 10 Admin and health | Partly | Fleet, employee and log views belong to the web portal unless a terminal API is added |
