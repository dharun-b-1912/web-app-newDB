const { createClient } = require('@supabase/supabase-js');
require('dotenv').config();

const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
const electraOrg = 'c5ab6b03-adde-47cc-a033-064f4c39b21e';

async function checkDayPunches() {
  const { data: punches } = await supabase
    .from('attendance_punches')
    .select('*')
    .eq('organization_id', electraOrg)
    .eq('attendance_date', '2026-11-24')
    .order('punch_time', { ascending: true });

  console.log(`Total punches on 2026-11-24: ${punches?.length}`);

  // Group by employee
  const byEmp = {};
  punches.forEach(p => {
    if (!byEmp[p.employee_id]) byEmp[p.employee_id] = [];
    byEmp[p.employee_id].push(p);
  });

  console.log(`Unique employees on 2026-11-24: ${Object.keys(byEmp).length}`);
  
  let both = 0, inOnly = 0, outOnly = 0, multi = 0;
  for (const [empId, list] of Object.entries(byEmp)) {
    const ins = list.filter(p => p.punch_type === 'CHECK_IN');
    const outs = list.filter(p => p.punch_type === 'CHECK_OUT');
    if (ins.length > 0 && outs.length > 0) both++;
    else if (ins.length > 0) inOnly++;
    else if (outs.length > 0) outOnly++;
    if (list.length > 2) multi++;
  }
  console.log(`Both In and Out: ${both}, In Only: ${inOnly}, Out Only: ${outOnly}, Multi (>2): ${multi}`);

  // Sample 3 employees with both
  console.log('\nSample employee with both:');
  for (const [empId, list] of Object.entries(byEmp)) {
    const ins = list.filter(p => p.punch_type === 'CHECK_IN');
    const outs = list.filter(p => p.punch_type === 'CHECK_OUT');
    if (ins.length > 0 && outs.length > 0) {
      console.log(`Emp: ${empId}`);
      list.forEach(p => {
        const ist = new Date(p.punch_time).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' });
        console.log(`  ${p.punch_type} at IST ${ist}`);
      });
      break;
    }
  }

  // Sample 3 employees with IN only
  console.log('\nSample employee with IN only:');
  for (const [empId, list] of Object.entries(byEmp)) {
    const ins = list.filter(p => p.punch_type === 'CHECK_IN');
    const outs = list.filter(p => p.punch_type === 'CHECK_OUT');
    if (ins.length > 0 && outs.length === 0) {
      console.log(`Emp: ${empId}`);
      list.forEach(p => {
        const ist = new Date(p.punch_time).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' });
        console.log(`  ${p.punch_type} at IST ${ist}`);
      });
      break;
    }
  }
}

checkDayPunches().catch(console.error);
