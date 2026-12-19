# FacePoint UI architecture

- Keep `TerminalController` and the services; screens only read its state. No new packages or state framework.
- `lib/ui/theme.dart`: the colour tokens from the brief as constants plus one `ThemeData`. Roboto (platform default).
- `lib/ui/widgets.dart`: a shared widget is added when a second screen needs it, not before.
- `lib/ui/<screen>.dart`: one file per screen.
- **Kiosk flow:** idle home, live scan, result, back to home. No tab bar for employees.
  Admin tools sit behind the gear icon and the admin PIN (Phase 7).
- Successful results close after 5 s. Refusals, offline and flagged results stay until dismissed.
- **Preview mode** (`--dart-define=FACEPOINT_PREVIEW=true`): sample data from its own file, a visible
  "Preview" banner, nothing queued or sent. Production code never falls back to it.
- Layouts scroll and are checked at 320, 393 and 1280x800 (landscape).

## Where the mockups and the system disagree
| Mockup | Reality | Proposed |
|---|---|---|
| "Blink your eyes" | The model is passive | Show "Checking liveness"; no fake challenge |
| "Location Verified" | No geofence | Omit until built |
| Department, photo | Not in the roster | Name and code; add fields to the roster later |
| Late = actual - start - grace | Server records minutes since start once past grace | Show the server's number; agree the formula with HR |
| Break screens | Server has no break punches | Hide break buttons until it does |
| My Attendance, requests | Needs employee sign-in | Belongs in the employee app |
