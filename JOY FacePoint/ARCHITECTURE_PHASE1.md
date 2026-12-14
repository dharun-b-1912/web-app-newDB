# JOY FacePoint (JOY Smart Face Terminal) — Phase 1 Architecture & Feasibility Report

**Workspace:** `D:\web-app (2)\Joy PeopleHR\JOY FacePoint`  
**Status:** Phase 1 Audit & Prototype Scaffold (Existing Production `FaceAttend` & `attendance_punches` pipeline **untouched**)  
**Primary Launch Mode:** **Mode A — Shared Factory Kiosk** (with **Mode B — Assigned Employee Device** config built in)

---

## 1. Audit of Existing JOY PeopleHR Backend & Pipelines

| Existing Component | Location | Reusable Capabilities | Gaps for Smart Face Terminal |
| :--- | :--- | :--- | :--- |
| **FaceAttend Edge Function** | `supabase/functions/face-attend-verify/index.ts` | Challenges, consents (`faceattend_consents`), templates (`faceattend_templates`), geofence evaluation (`evaluateGpsAndGeofence`), atomic commit (`fn_commit_faceattend_punch`) | Currently expects an authenticated employee JWT (`1:1` user session); needs a **Terminal / Kiosk Device Token** mode (`1:N` scoped to terminal's authorized roster) |
| **Biometric Punch Ingestion** | `supabase/functions/biometric-punch-ingestion/index.ts` | Registered device auth via `biometric_devices` (`serial_number` + `x-device-token` + `x-tenant-id`), rate limiting (`500 req/min`), no `service_role` exposure | Designed for `PIN` punches; needs `face_verification_evidence`, `confidence_score`, `liveness_score`, `offline_event_id`, `clock_drift_ms`, and `break_action` fields |
| **Attendance & Daily Engine** | `attendance_punches`, `attendance_daily`, `attendance_break_events` | Automatic `attendance_daily` rollup, `current_work_state` (`WORKING` / `CHECKED_OUT`), break tracking, shift linkage | Offline delayed punches must be flagged `is_offline_sync = true`, `verification_confidence = PROVISIONAL` until server reconciliation |
| **Shifts, OT & Notifications** | `shifts`, `employee_shift_assignments`, `overtime-engine`, `notification-dispatcher` | Shift roster, late/early calc, OT policy, push/SMS outbox | None — terminal reuses existing shift & OT policies without duplicating tables |

---

## 2. Two Operating Models (Tenant-Configurable)

- **Mode A — Factory Kiosk Mode (Primary Launch):**
  - Single Android phone/tablet mounted at factory entrance, bound via `biometric_devices` (`terminal_mode = 'KIOSK'`).
  - Downloads encrypted `SFace` templates **only** for employees assigned to that factory/work_location (`1:N` scoped search — never cross-organization).
  - Supports Android Lock Task / Device-Owner Kiosk mode, explicit action selection (`Check-In`, `Check-Out`, `Break Start`, `Break End`).
- **Mode B — Assigned Employee Device Mode (Config Ready):**
  - Company-owned phone bound 1:1 to a specific employee (`1:1` verification + device binding + geofence/Wi-Fi/BLE check).

---

## 3. Self-Hosted Biometric Model Stack (Commercially Usable)

> **License Rule:** Never bundle `InsightFace` `buffalo_l` / `antelopev2` or research-only weights. Verify exact SHA-256 hashes & licenses before production release.

1. **Detection & Alignment:** **OpenCV YuNet** (`MIT` model-directory license, ONNX) — fast face + 5-point landmark detection.
2. **Recognition & Embedding:** **OpenCV SFace** (`Apache 2.0` license, ONNX, 128-D L2-normalized embedding) — benchmarked against `MobileFaceNet` / `AdaFace` on factory pilot dataset before freezing thresholds.
3. **Liveness / Anti-Spoofing:** **MiniFASNetV2 LiteRT** (`Apache 2.0`, `.tflite`) — passive presentation-attack detection + randomized blink/head-turn challenge for screen/photo replay defense.
4. **Native Bridge:** Android Kotlin (`MethodChannel` / `PlatformView` in `com.joypeoplehr.facepoint`) running CameraX + LiteRT + ONNX Runtime locally, returning structured scores (`livenessScore`, `similarityScore`, `qualityOk`, `embeddingHash`) — never a raw `face_verified = true` boolean.

---

## 4. Offline Queue & Security Rules

- **Encrypted Local Queue (`SQLite` + `Android Keystore` AES-GCM):**
  - Every offline event stores: `event_id` (UUIDv7), `monotonic_seq`, `terminal_id`, `organization_id`, `employee_id`, `action` (`CHECK_IN` / `CHECK_OUT` / `BREAK_START` / `BREAK_END`), `device_captured_at`, `liveness_score`, `similarity_score`, `model_version`, `gps_lat`, `gps_lng`, `wifi_bssid`, `hmac_signature`.
- **Reconciliation Safeguards:**
  - Server checks monotonic sequence, `idempotency_key`, and `clock_drift = |server_received_at - device_captured_at|`.
  - Punches with drift > threshold or offline origin are marked **Provisional / Flagged for HR Review** and never silently alter finalized payroll.

---

## 5. Dedicated App Screens (6 Screens)

1. **Face Scan** — Live CameraX + YuNet bounding box + MiniFASNet liveness + 1:N / 1:1 SFace match
2. **Attendance** — Action confirmation (`Check-In`, `Check-Out`, `Break Start/End`), shift & late/early status
3. **Shift & OT** — Active terminal roster shifts & OT policy summary
4. **Sync Status** — Encrypted offline queue (`Local`, `Synced`, `Pending`, `Flagged`) + manual sync trigger
5. **Device Health** — Camera, GPS, Battery/Charging, Storage, Root/Tamper check, Network status
6. **Audit Logs** — Local immutable event log + sync reconciliation status
