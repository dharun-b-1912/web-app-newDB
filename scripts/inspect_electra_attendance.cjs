const { createClient } = require('@supabase/supabase-js');
require('dotenv').config();

const supabaseUrl = process.env.SUPABASE_URL || 'https://ysiajemrqakfngasehhi.supabase.co';
const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InlzaWFqZW1ycWFrZm5nYXNlaGhpIiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImlhdCI6MTc4ODQxNDEwOSwiZXhwIjoyMTAzOTkwMTA5fQ.D6xZ3REU8mTG9DmSufj8DnAH6qSyMvbukqyf5z9lvxc';

const supabase = createClient(supabaseUrl, supabaseKey);

const electraOrg = 'c5ab6b03-adde-47cc-a033-064f4c39b21e';
const electraCompany = 'c0bbfb28-1500-4ebb-aba8-453b3681f342';

async function main() {
  console.log('--- Checking Electra EV Departments ---');
  const { data: depts } = await supabase.from('departments').select('id, name, code').eq('organization_id', electraOrg);
  console.log('Departments:', depts);

  console.log('--- Checking Electra EV Shifts ---');
  const { data: shifts } = await supabase.from('shifts').select('*').eq('organization_id', electraOrg);
  console.log('Shifts count:', shifts ? shifts.length : 0, shifts);

  console.log('--- Checking Electra EV Employees ---');
  const { data: emps, count: empCount } = await supabase.from('employees')
    .select('id, employee_code, first_name, last_name, department_id, employment_status, is_active, metadata', { count: 'exact' })
    .eq('company_id', electraCompany);
  console.log('Total Electra EV employees in DB:', empCount);
  if (emps && emps.length > 0) {
    console.log('Sample employee:', emps[0]);
  }

  console.log('--- Checking Attendance Records ---');
  const { data: attRecords, count: attCount } = await supabase.from('attendance_records')
    .select('*', { count: 'exact' })
    .eq('organization_id', electraOrg)
    .limit(5);
  console.log('Total attendance_records count:', attCount, 'Sample:', attRecords);

  console.log('--- Checking Attendance Punches ---');
  const { data: punches, count: punchCount } = await supabase.from('attendance_punches')
    .select('*', { count: 'exact' })
    .eq('organization_id', electraOrg)
    .order('punch_time', { ascending: false })
    .limit(10);
  console.log('Total attendance_punches count for Electra:', punchCount);
  if (punches && punches.length > 0) {
    console.log('Sample punch:', punches[0]);
    console.log('Date range of latest 10 punches:', punches.map(p => ({ time: p.punch_time, emp: p.employee_id, code: p.employee_code, type: p.punch_type })));
  }

  console.log('--- Checking Date Range of All Punches ---');
  const { data: oldest } = await supabase.from('attendance_punches')
    .select('punch_time')
    .eq('organization_id', electraOrg)
    .order('punch_time', { ascending: true })
    .limit(1);
  const { data: newest } = await supabase.from('attendance_punches')
    .select('punch_time')
    .eq('organization_id', electraOrg)
    .order('punch_time', { ascending: false })
    .limit(1);
  console.log('Oldest punch:', oldest?.[0]?.punch_time, 'Newest punch:', newest?.[0]?.punch_time);

  console.log('--- Checking Biometric / Device Users (Enrolled) ---');
  const { data: devices } = await supabase.from('biometric_devices').select('*').eq('organization_id', electraOrg);
  console.log('Devices:', devices);
}

main().catch(console.error);
