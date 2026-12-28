import fs from 'fs';
import path from 'path';

// Hostinger's Node.js/Express deployment manages public_html/.htaccess natively
// for LiteSpeed/Passenger routing. Do NOT overwrite or strip Passenger blocks.
console.log('[sync_hostinger_htaccess] Preserving Hostinger native Passenger .htaccess (no-op).');
process.exit(0);
