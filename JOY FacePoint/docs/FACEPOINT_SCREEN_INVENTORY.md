# FacePoint screen inventory

| Screen | Phase | Data available today |
|---|---|---|
| Kiosk home | 1 | Yes |
| Live face scan | 1 | Yes |
| Check-in result | 1 | Yes |
| Check-out, late, flagged, offline results | 5 | Yes (server reply) |
| Not recognised, liveness failed, camera quality, not enrolled | 4 | Yes |
| Break start / end | 5 | No server support |
| Enrollment: verify, capture, review, done | 3 | Yes, without photo and department |
| Sync dashboard, progress, completed | 6 | Yes, from the local queue |
| Device health | 7 | Camera, storage, root, network |
| Welcome, mode, register, QR, factory, shift, sync settings | 2 | Needs a registration API |
| Missed punch, regularization, my requests | 6 | Needs employee sign-in |
| Admin dashboard, employees, devices, logs, policies | 7 | Needs an admin API; the web portal has the data |

## Screen series 01-58 (build order)
Built one at a time, each approved before the next. All share `lib/ui/theme.dart`, `motion.dart`, `brand.dart` and the single `Navigator`.

| # | Screen | State |
|---|--------|-------|
| 01 | Welcome | approved; then redrawn around the supplied artwork (assets/welcome.webp), light theme, approved |
| 02 | Choose Setup Mode | approved |
| 03 | Device Registration | approved; terminal key only (no organization code, device name or QR on the server) |
| 04 | QR Registration Scanner | approved; server code check pending, nothing is accepted |
| 05 | Registration Success | approved; server sends no device name or registration date |
| 06 | Factory Setup | approved; assignment is read-only (fixed at provisioning), no gates, function change not deployed |
| 07 | Shift & Policy Setup | approved; read-only (rosters and policies stay in JOY PeopleHR), function change not deployed |
| 08 | Sync Settings & Review | approved; sync behavior is fixed, no server activation step exists |
| 09 | Enrollment Home | approved; enrolled, pending and consent-withdrawn only; function change not deployed |
| 10 | Employee Verification | approved; identity is an unrecorded administrator check, consent is recorded at enrollment; function change not deployed |
| 11 | Enrollment Preparation | approved; real camera check, no preview or enrollment session |
| 12 | Front Face Capture | approved; consent then capture, checks on the photo only, nothing uploaded |
| 13 | Multi-Angle Face Capture | approved; left and right, head angle not measured, nothing uploaded |
| 14 | Enrollment Review | approved; submits through facepoint-roster enroll, not run against a live server |
| 15 | Enrollment Success | approved; success only after the server reports an active enrollment |
| 16 | Kiosk Ready | approved; admin access needs the server to accept the admin PIN (function not deployed) |
| 17 | Live Face Detection | built, not yet run on a phone |
| 18 | Liveness Challenge | built, awaiting approval; on-device model only, not verified or recorded by the server |
| 19 | Identity Verification | approved; on-device match against the terminal roster, not verified by the server |
| 20 | Verification Success | approved; punches only on the button, attendance status not available to the kiosk |
| 18 | Liveness challenge | not built; the model is passive, no challenge exists |
| 21 | Check-In Success | approved; success only on server acknowledgement, time is the kiosk clock |
| 22 | Check-Out Success | approved; shares screen 21, server gives no early-departure classification |
| 23 | Break Started | approved as preview only: no service lets a kiosk record a break |
| 24 | Break Ended | approved as preview only: no service lets a kiosk record a break |
| 27 | Face Mismatch / Retry | approved; the match runs on the device, so there is no server attempt count, cooldown or lockout |
| 28 | Liveness Failed | approved; the check is passive and on the device, so no server attempt count, cooldown, challenge or replay control |
| 29 | Camera Quality Error | built, awaiting approval; covers the four problems the app detects (permission, no camera, camera will not start, detector will not start). Settings opener not tried on a device |
| 25 | Late Arrival Result | approved; shares screen 21; the server returns late minutes but no shift start, grace period or approval |
| 26 | Early Departure Result | approved as preview only: the punch function returns no early-exit minutes, shift end, grace or approval |
| 30-40 | Employee app and requests | not built; needs employee sign-in |
| 41-46 | Offline and sync | offline result built; sync screens not restyled |
| 47-58 | Factory administration | not built; needs admin authentication |
