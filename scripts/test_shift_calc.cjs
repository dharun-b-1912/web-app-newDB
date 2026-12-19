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
    if (filterCol && filterVal) q = q.eq(filterCol, filterVal);
    const { data, error } = await q;
    if (error) break;
    if (!data || data.length === 0) break;
    all.push(...data);
    if (data.length < batchSize) break;
    from += batchSize;
  }
  return all;
}

function detectShift(inDate) {
  const h = inDate.getHours();
  const m = inDate.getMinutes();
  const totalMins = h * 60 + m;

  // Shift 1: 06:00 - 14:30 (typical arrivals 05:00 - 08:00)
  if (totalMins >= 5 * 60 && totalMins < 8 * 60) {
    return { name: 'Shift 1 (06:00 AM - 02:30 PM)', code: 'SHIFT-1', stdHours: 8.0 };
  }
  // General Shift: 08:30 - 17:00 (typical arrivals 08:00 - 12:00)
  if (totalMins >= 8 * 60 && totalMins < 13 * 60) {
    return { name: 'General Shift (08:30 AM - 05:00 PM)', code: 'GEN-01', stdHours: 8.0 };
  }
  // Shift 2: 14:30 - 23:00 (typical arrivals 13:00 - 17:00)
  if (totalMins >= 13 * 60 && totalMins < 18 * 60) {
    return { name: 'Shift 2 (02:30 PM - 11:00 PM)', code: 'SHIFT-2', stdHours: 8.0 };
  }
  // Shift 3: 23:00 - 06:00
  return { name: 'Shift 3 (11:00 PM - 06:00 AM)', code: 'SHIFT-3', stdHours: 7.0 };
}

async function run() {
  const emps = await fetchAll('employees', 'id, employee_code, first_name, last_name, department_id, designation_id, metadata', 'company_id', electraCompany);
  const punches = await fetchAll('attendance_punches', '*', 'organization_id', electraOrg);

  const dates = ['2026-11-23', '2026-11-24', '2026-11-25', '2026-11-26', '2026-11-27', '2026-11-28', '2026-11-29'];

  const shiftStats = {};

  dates.forEach(date => {
    const dayPunches = punches.filter(p => (p.attendance_date || p.punch_time.split('T')[0]) === date);
    const byEmp = {};
    dayPunches.forEach(p => {
      if (!p.employee_id) return;
      if (!byEmp[p.employee_id]) byEmp[p.employee_id] = [];
      byEmp[p.employee_id].push(p);
    });

    for (const [empId, pList] of Object.entries(byEmp)) {
      pList.sort((a, b) => new Date(a.punch_time) - new Date(b.punch_time));
      const firstPunch = new Date(pList[0].punch_time);
      const shift = detectShift(firstPunch);
      shiftStats[shift.code] = (shiftStats[shift.code] || 0) + 1;
    }
  });

  console.log('Weekly Shift Distribution (Punches):', shiftStats);
}

run().catch(console.error);
