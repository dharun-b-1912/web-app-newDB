const { createClient } = require('@supabase/supabase-js');
require('dotenv').config();

const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
const electraOrg = 'c5ab6b03-adde-47cc-a033-064f4c39b21e';

async function checkPunches() {
  const { data: punches } = await supabase
    .from('attendance_punches')
    .select('*')
    .eq('organization_id', electraOrg)
    .order('punch_time', { ascending: true })
    .limit(50);

  console.log('First 20 punches sample:');
  punches.slice(0, 20).forEach(p => {
    const localTime = new Date(p.punch_time).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' });
    console.log(`Punch: ${p.punch_time} -> IST: ${localTime} | Type: ${p.punch_type} | Emp: ${p.employee_id?.slice(0, 8)}`);
  });
}

checkPunches().catch(console.error);
