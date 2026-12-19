# FacePoint UI implementation plan

| Step | Deliverable | Gate |
|---|---|---|
| 1 | Theme, kiosk home, live scan, check-in result, preview mode | You approve the look from screenshots |
| 2 | Check-out, late, offline, flagged and all failure screens | |
| 3 | Enrollment flow restyled into steps | |
| 4 | Sync and device health screens | |
| 5 | Registration and factory setup | A registration API is designed and approved |
| 6 | Admin screens and regularization | Decide: terminal, web portal or employee app |
| 7 | Responsive, device and security QA | A physical Android phone; deploy approval |

Each step ends with `flutter analyze`, `flutter test` and a debug build.
The final report classifies every feature as tested, awaiting integration, UI-only, missing or blocked.
