# JOY FacePoint — Engineering Handoff Brief

## 1. Non-Negotiable Rules & Constraints
- **Do NOT modify existing production `FaceAttend`** (`../flutter_app/lib/features/face_attend` or `../supabase/functions/face-attend-verify`).
- **Commercial licensing only:** Use only MIT / Apache 2.0 model weights (`YuNet`, `SFace`, `MiniFASNetV2`). Never bundle `InsightFace` `buffalo_l` or `antelopev2` research-only weights.
- **Never trust a bare boolean:** Always emit structured verification evidence (`similarityScore`, `livenessScore`, `modelVersion`, `payloadSignature`, `confidenceLevel`).
- **Tenant & terminal scoping:** Mode A (`1:N`) must only compare against the authorized roster for that `organizationId` / `terminalId`; Mode B (`1:1`) compares only against the assigned employee.

## 2. Completed & Verified Work
- **Models & Manifest (`MODEL_MANIFEST.json` + `android/app/src/main/assets/models/`):**
  - `face_detection_yunet_2023mar.onnx` — MIT (OpenCV Zoo), 232,589 bytes, SHA-256 `8f2383e4dd3cfbb4553ea8718107fc0423210dc964f9f4280604804ed2552fa4`
  - `face_recognition_sface_2021dec.onnx` — Apache 2.0 (OpenCV Zoo), 38,696,353 bytes, SHA-256 `0ba9fbfa01b5270c96627c4ef784da859931e02f04419c829e83484087c34e79`
  - `silentface.tflite` — Apache 2.0 (LiteRT Community MiniFASNetV2), 1,850,744 bytes, SHA-256 `4ff758f470b757d9005b418c9978693f09b8f2a5e7b7ee848c160db21208e1b2`
- **Native Android Biometric Engine:**
  - `android/app/src/main/kotlin/com/joypeoplehr/joy_facepoint/BiometricInferenceEngine.kt`: Verifies SHA-256 hashes of all 3 bundled assets, checks frame brightness/size, detects faces via YuNet (enforces `faceCount == 1`), runs MiniFASNetV2 passive liveness, and extracts L2-normalized 128-D SFace embeddings.
  - `android/app/src/main/kotlin/com/joypeoplehr/joy_facepoint/MainActivity.kt`: Exposes `evaluateFrame`, `getEngineInfo`, `cosineSimilarity`, `checkDeviceIntegrity` (`com.joypeoplehr.joy_facepoint/biometric`) and `setKioskLock`, `isInLockTaskMode` (`com.joypeoplehr.joy_facepoint/kiosk`).
  - `android/app/build.gradle.kts`, `settings.gradle.kts`, `gradle.properties`, `AndroidManifest.xml`: Configured `minSdk = 24`, `noCompress` for `.tflite`/`.onnx`, `onnxruntime-android:1.20.0`, `tensorflow-lite:2.16.1`, `exifinterface:1.3.7`, `kotlin.incremental=false` (Windows cross-drive fix), and `CAMERA` / `INTERNET` / `ACCESS_NETWORK_STATE` / `ACCESS_FINE_LOCATION` permissions.
- **Flutter Application (`lib/`):**
  - `lib/main.dart`: 6 terminal tabs (Face Scan with live `CameraPreview`, Attendance, Shift & OT, Sync, Health, Audit).
  - `lib/core/services/native_biometric_bridge.dart`: MethodChannel wrapper including `evaluateFrame(Uint8List)`.
  - `lib/core/services/offline_queue_service.dart`: SQLite offline event queue with monotonic sequence numbers and SHA-256 payload signatures.
  - `lib/core/services/terminal_controller.dart`: Mode A (`1:N`) / Mode B (`1:1`) verification, live frame pipeline (`verifyCapturedFrameAndRecord`), and Supabase sync (`POST {SUPABASE_URL}/functions/v1/biometric-punch-ingestion`).
- **Latest Verification Results:**
  - `flutter analyze`: `No issues found!`
  - `flutter test`: `All tests passed!` (1/1)
  - `flutter build apk --debug`: `Built build\app\outputs\flutter-apk\app-debug.apk` (exit code 0)

## 3. State on 2026-12-14 (branch feat/facepoint-enrollment)
Sections 2 above describe the earlier prototype. Current design and status: `docs/`.

Before a pilot, in order:
1. Run the live schema query in `docs/superpowers/notes/live-schema.md`.
2. On a physical Android phone: detection, alignment, match scores, photo/screen spoof.
3. With explicit approval: apply migration `20261214_203`, set the `FACEPOINT_TEMPLATE_KEY` secret, deploy `facepoint-roster`.
4. Register each terminal: set `FACEPOINT_ADMIN_PIN`, run `node scripts/provision-terminal.mjs`, apply the SQL,
   then type the printed key on the device (gear, Health, Terminal key). Build with only
   `--dart-define=SUPABASE_URL=...` and `SUPABASE_ANON_KEY=...`; the terminal key is never built in.

Unlock enrollment after 5 wrong PINs:
`UPDATE public.facepoint_terminals SET failed_pin_count = 0 WHERE id = '<terminal id>';`
Revoke a terminal: `UPDATE public.facepoint_terminals SET revoked_at = now() WHERE id = '<terminal id>';`

See the screens without a backend: `flutter run --dart-define=FACEPOINT_PREVIEW=true`.
