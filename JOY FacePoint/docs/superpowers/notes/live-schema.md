# Live schema check — PENDING (blocks deployment)

Run in the Supabase SQL editor (read-only) and paste the result here:

```sql
select table_name, column_name, data_type from information_schema.columns
where table_schema='public' and table_name in ('organizations','employees','biometric_devices','biometric_device_users','work_locations','employee_work_location_assignments','shift_rosters','faceattend_consents')
order by 1, ordinal_position;
```

Must confirm: `biometric_device_users.mapped_employee_id` exists. No repo migration creates it,
yet `biometric-punch-ingestion` selects it and `facepoint-roster` relies on it.
