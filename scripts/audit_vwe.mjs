import fs from 'fs';

const vwe = fs.readFileSync('src/features/vendor/components/VendorWageEngineTab.tsx', 'utf8');
const lines = vwe.split('\n');
console.log('--- VendorWageEngineTab.tsx lines 1-120 ---');
console.log(lines.slice(0, 120).join('\n'));
