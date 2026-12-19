const { createClient } = require('@supabase/supabase-js');
require('dotenv').config();

const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
const electraOrg = 'c5ab6b03-adde-47cc-a033-064f4c39b21e';
const electraCompany = 'c0bbfb28-1500-4ebb-aba8-453b3681f342';

async function fetchAll(table, selectStr, filterCol, filterVal) {
  let all = [];
  let from = 0;
  const batchSize = 1000;
  while (true) {
    let q = supabase.from(table).select(selectStr).range(from, from + batchSize - 1);
    if (filterCol && filterVal) {
      q = q.eq(filterCol, filterVal);
    }
    const { data, error } = await q;
    if (error) {
      console.error(`Error fetching ${table}:`, error);
      break;
    }
    if (!data || data.length === 0) break;
    all.push(...data);
    if (data.length < batchSize) break;
    from += batchSize;
  }
  return all;
}

async function analyze() {
  console.log('Fetching all Electra employees...');
  const emps = await fetchAll('employees', '*', 'company_id', electraCompany);
  console.log(`Fetched ${emps.length} Electra EV employees.`);

  const depts = await fetchAll('departments', 'id, name, code', 'organization_id', electraOrg);
  const deptMap = Object.fromEntries(depts.map(d => [d.id, d.name]));

  const desigs = await fetchAll('designations', 'id, name', 'organization_id', electraOrg);
  const desigMap = Object.fromEntries(desigs.map(d => [d.id, d.name]));

  const shifts = await fetchAll('shifts', '*', 'organization_id', electraOrg);
  console.log(`Shifts available: ${shifts.length}`);

  console.log('Fetching all Electra punches...');
  const punches = await fetchAll('attendance_punches', '*', 'organization_id', electraOrg);
  console.log(`Fetched ${punches.length} total attendance punches for Electra EV.`);

  // Dates summary
  const dateCounts = {};
  punches.forEach(p => {
    const d = p.attendance_date || (p.punch_time ? p.punch_time.split('T')[0] : 'unknown');
    dateCounts[d] = (dateCounts[d] || 0) + 1;
  });
  console.log('Punches per date:');
  console.table(dateCounts);

  // Group punches by employee_id
  const empPunchMap = {};
  punches.forEach(p => {
    if (!p.employee_id) return;
    if (!empPunchMap[p.employee_id]) empPunchMap[p.employee_id] = [];
    empPunchMap[p.employee_id].push(p);
  });

  const enrolledEmpIds = new Set(Object.keys(empPunchMap));
  // Also check if any employee has metadata indicating enrollment
  emps.forEach(e => {
    if (e.metadata?.biometric_pin || e.metadata?.biometric_enrolled || e.metadata?.biometric_enrolled_at || e.metadata?.pin) {
      enrolledEmpIds.add(e.id);
    }
  });

  console.log(`\nEnrolled Employees count: ${enrolledEmpIds.size}`);
  const nonEnrolled = emps.filter(e => !enrolledEmpIds.has(e.id));
  console.log(`Non-Enrolled Employees count: ${nonEnrolled.length}`);

  console.log('\nSample 5 Non-Enrolled:');
  nonEnrolled.slice(0, 5).forEach(e => {
    console.log(`- ${e.employee_code}: ${e.first_name} ${e.last_name || ''} (Dept: ${deptMap[e.department_id] || 'Unknown'})`);
  });
}

analyze().catch(console.error);
