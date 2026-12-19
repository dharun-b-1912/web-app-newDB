const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');
const { createClient } = require('@supabase/supabase-js');
require('dotenv').config();

const FLUTTER_DIR = path.resolve(__dirname, '..', 'flutter_app');
const ROOT_DIR = path.resolve(__dirname, '..');

const envPath = `C:\\Windows\\System32;C:\\Windows\\System32\\WindowsPowerShell\\v1.0;C:\\src\\flutter\\bin;${process.env.USERPROFILE}\\AppData\\Local\\Pub\\Cache\\bin;${process.env.PATH}`;

console.log('============================================================');
console.log('▶ [BUILD] Compiling Android App Bundle (.aab) for Play Store');
console.log('  Target: flutter build appbundle --release');
console.log('============================================================');

try {
  execSync('flutter build appbundle --release', {
    cwd: FLUTTER_DIR,
    stdio: 'inherit',
    env: { ...process.env, PATH: envPath }
  });
  console.log('✓ Compilation finished successfully!');
} catch (error) {
  console.error('❌ Flutter appbundle compilation failed:', error.message);
  process.exit(1);
}

const aabDefaultPath = path.join(FLUTTER_DIR, 'build', 'app', 'outputs', 'bundle', 'release', 'app-release.aab');

if (!fs.existsSync(aabDefaultPath)) {
  console.error(`❌ Expected .aab file not found at: ${aabDefaultPath}`);
  process.exit(1);
}

const stats = fs.statSync(aabDefaultPath);
const sizeMb = (stats.size / (1024 * 1024)).toFixed(2);
console.log(`\n🎉 Success! Built AAB: ${aabDefaultPath} (${sizeMb} MB)`);

// Copy to root directory with clear descriptive release name
const rootAabName = 'JOY_PeopleHR_v1.1.21_build43_playstore_release.aab';
const rootAabPath = path.join(ROOT_DIR, rootAabName);
fs.copyFileSync(aabDefaultPath, rootAabPath);
console.log(`✓ Copied to root: ${rootAabPath}`);

// Copy to artifact directory if available
const artifactDir = 'C:\\Users\\hp\\.gemini\\antigravity\\brain\\88a8e3c3-8803-4911-beff-d8023740baa4';
if (fs.existsSync(artifactDir)) {
  const artifactPath = path.join(artifactDir, rootAabName);
  fs.copyFileSync(aabDefaultPath, artifactPath);
  console.log(`✓ Copied to artifact directory: ${artifactPath}`);
}

// Update Supabase app_versions
async function updateAppVersions() {
  const sbUrl = process.env.VITE_SUPABASE_URL || 'https://ysiajemrqakfngasehhi.supabase.co';
  const sbKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!sbKey) return;
  const sb = createClient(sbUrl, sbKey);

  const { data, error } = await sb.from('app_versions')
    .update({
      latest_version: '1.1.21',
      latest_build_number: 43,
      release_notes: '• Strict multi-tenant & recipient push/realtime notification isolation\n• Unsubscribed from legacy global FCM topics (org/emp/user scoped only)\n• Scoped payslips, shifts, work locations & document listeners',
      updated_at: new Date().toISOString()
    })
    .eq('platform', 'android')
    .select();
  console.log('✓ Updated Supabase app_versions for Android:', data ? 'SUCCESS' : error?.message);
}

updateAppVersions().catch(console.error);
