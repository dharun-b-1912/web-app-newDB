import { readFileSync, writeFileSync } from 'fs';

// ─── 1. VendorPortalWorkspace.tsx ───────────────────────────────────────────
{
  const file = 'src/features/vendor/VendorPortalWorkspace.tsx';
  let src = readFileSync(file, 'utf8');

  // 1a. Remove 'communication' from union type (line ~200)
  src = src.replace(
    `    | 'communication'\n    | 'reports'\n    | 'miss_report'\n    | 'leaderboard' => {`,
    `    | 'reports'\n    | 'miss_report'\n    | 'leaderboard' => {`
  );

  // 1b. Remove communication route mapping (line ~228)
  src = src.replace(
    `    if (r.includes('communication') || r.includes('desk')) return 'communication';\n`,
    ``
  );

  // 1c. Remove 'communication' from useState union type (line ~249)
  src = src.replace(
    `    | 'communication'\n    | 'reports'\n    | 'miss_report'\n    | 'leaderboard'\n  >(() => mapRouteToTab(initialTab));`,
    `    | 'reports'\n    | 'miss_report'\n    | 'leaderboard'\n  >(() => mapRouteToTab(initialTab));`
  );

  // 1d. Remove setActiveTab('communication') block (line ~436-437)
  src = src.replace(
    `  } else if (['communication', 'tickets'].includes(cleanTab)) {\n      setActiveTab('communication');\n    }`,
    ``
  );

  // 1e. Remove 'communication' from OPERATIONS_TAB_IDS (line ~1310)
  src = src.replace(
    `const OPERATIONS_TAB_IDS = ['workforce', 'attendance', 'leaderboard', 'assets', 'communication', 'reports', 'miss_report', 'payroll'];`,
    `const OPERATIONS_TAB_IDS = ['workforce', 'attendance', 'leaderboard', 'assets', 'reports', 'miss_report', 'payroll'];`
  );

  // 1f. Remove communication tab from operationsTabs array (line ~1398)
  src = src.replace(
    `    { id: 'communication', label: 'Communication Desk', icon: MessageSquare },\n    { id: 'reports',`,
    `    { id: 'reports',`
  );

  // 1g. Remove case 'communication' from getTabMetadata (line ~1476-1480)
  src = src.replace(
    `      case 'communication':\n        return {\n          title: 'Vendor Collaboration & Support Desk',\n          subtitle: 'Two-way request ticketing, statutory inquiries, and auditable clarification threads.',\n        };\n`,
    ``
  );

  // 1h. Remove communication tab render block (line ~4045-4054)
  src = src.replace(
    `        {/* TAB: VENDOR COMMUNICATION & TICKETS */}\n        {activeTab === 'communication' && (\n          <VendorCommunicationTab\n            vendorId={vendorProfile.id || undefined}\n            vendorCode={vendorProfile.vendorCode}\n            vendorName={vendorProfile.legalName}\n            vendorPhone={vendorProfile.authorizedContact?.phone || '+91 98401 23456'}\n            organizationId={vendorProfile.organizationId || activeOrgId}\n          />\n        )}\n\n        {/* TAB: VENDOR OPERATIONAL REPORTS`,
    `        {/* TAB: VENDOR OPERATIONAL REPORTS`
  );

  writeFileSync(file, src, 'utf8');
  console.log('✅ VendorPortalWorkspace.tsx patched');
}

// ─── 2. App.tsx ─────────────────────────────────────────────────────────────
{
  const file = 'src/App.tsx';
  let src = readFileSync(file, 'utf8');

  // Remove vendor-communication cases (they fall through to the next case group)
  src = src.replace(
    `      case 'vendor-communication':\n      case 'vendor/communication':\n`,
    ``
  );

  writeFileSync(file, src, 'utf8');
  console.log('✅ App.tsx patched');
}

// ─── 3. urlRouter.ts ────────────────────────────────────────────────────────
{
  const file = 'src/lib/router/urlRouter.ts';
  let src = readFileSync(file, 'utf8');

  // Remove forward mapping
  src = src.replace(
    `  '/vendor-portal/communication': 'vendor-communication',\n`,
    ``
  );

  // Remove reverse mapping
  src = src.replace(
    `  'vendor-communication': '/vendor-portal/communication',\n`,
    ``
  );

  writeFileSync(file, src, 'utf8');
  console.log('✅ urlRouter.ts patched');
}

console.log('\n✅ All Communication Desk references removed successfully.');
