const { createClient } = require('@supabase/supabase-js');
require('dotenv').config();

const supabaseUrl = process.env.SUPABASE_URL || 'https://ysiajemrqakfngasehhi.supabase.co';
const supabaseKey =
  process.env.SUPABASE_SERVICE_ROLE_KEY ||
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InlzaWFqZW1ycWFrZm5nYXNlaGhpIiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImlhdCI6MTc4ODQxNDEwOSwiZXhwIjoyMTAzOTkwMTA5fQ.D6xZ3REU8mTG9DmSufj8DnAH6qSyMvbukqyf5z9lvxc';

const supabase = createClient(supabaseUrl, supabaseKey);

const RELEASE_VERSION = '1.1.30';
const RELEASE_BUILD_NUMBER = 52;
const RELEASE_NOTES = [
  '• Faster profile & attendance loading on low-bandwidth mobile networks (SWR cache)',
  '• Live on-duty shift tracking overlay (km/h speed & distance) between Check-In and Check-Out',
  '• Improved indoor Wi-Fi/Cell location accuracy & office geofence stationary anchor',
  '• Background bitmap memory optimization for smoother performance',
].join('\n');

async function main() {
  const sendPush = process.argv.includes('--send-push');

  console.log(`Updating app_versions (android) -> ${RELEASE_VERSION} (${RELEASE_BUILD_NUMBER})...`);
  const { data, error } = await supabase
    .from('app_versions')
    .update({
      latest_version: RELEASE_VERSION,
      latest_build_number: RELEASE_BUILD_NUMBER,
      is_active: true,
      is_force_update: false,
      release_notes: RELEASE_NOTES,
      play_store_url: 'https://play.google.com/store/apps/details?id=com.joypeoplehr.app',
      updated_at: new Date().toISOString(),
    })
    .eq('platform', 'android')
    .select()
    .single();

  if (error) throw new Error(`app_versions update failed: ${error.message}`);
  console.log('Updated app_versions:', data.latest_version, data.latest_build_number);

  if (!sendPush) {
    console.log('In-app update banner is now live. Pass --send-push to also send FCM push notifications.');
    return;
  }

  const { data: emps, error: empErr } = await supabase
    .from('employees')
    .select('id, organization_id')
    .eq('employment_status', 'ACTIVE')
    .is('deleted_at', null);

  if (empErr) throw new Error(`Failed to fetch active employees: ${empErr.message}`);

  console.log(`Sending update push notification to ${emps.length} active employees...`);
  let sent = 0;
  for (const emp of emps) {
    try {
      await supabase.functions.invoke('send-push', {
        body: {
          employee_id: emp.id,
          organization_id: emp.organization_id,
          title: `JOY PeopleHR v${RELEASE_VERSION} Available`,
          body: 'Update now on Google Play for faster check-ins, live shift speed overlay, and improved indoor GPS.',
          data: {
            action: 'APP_UPDATE',
            route: 'home',
            version: RELEASE_VERSION,
            build_number: String(RELEASE_BUILD_NUMBER),
          },
        },
      });
      sent++;
    } catch (_) {}
  }
  console.log(`Push notifications dispatched: ${sent}/${emps.length}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
