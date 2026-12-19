const fs = require('fs');
const path = require('path');
const ExcelJS = require('exceljs');
require('dotenv').config();

async function main() {
  const pubDir = path.join('D:', 'web-app (2)', 'Joy PeopleHR', 'public');
  const monthlyFile = path.join(pubDir, 'Joy_Corporate_Monthly_Attendance_Report_Dec_2026.xlsx');
  const weeklyFile = path.join(pubDir, 'Joy_Corporate_Weekly_Attendance_Report_10_16_Dec_2026.xlsx');
  const pdfFile = path.join(pubDir, 'Joy_Corporate_Attendance_Report_Dec_2026.pdf');

  // Verify both Excel files open cleanly and read their summary lines
  const wbM = new ExcelJS.Workbook();
  await wbM.xlsx.readFile(monthlyFile);
  const mSummary = wbM.getWorksheet('1_Overview_&_Hierarchy').getCell('A2').value;

  const wbW = new ExcelJS.Workbook();
  await wbW.xlsx.readFile(weeklyFile);
  const wSummary = wbW.getWorksheet('1_Overview_&_Hierarchy').getCell('A2').value;

  const pdfBytes = fs.readFileSync(pdfFile);

  console.log('Verified Monthly:', wbM.worksheets.length, 'sheets |', mSummary);
  console.log('Verified Weekly:', wbW.worksheets.length, 'sheets |', wSummary);
  console.log('Verified PDF:', pdfBytes.length, 'bytes');

  const resendKey = process.env.RESEND_API_KEY;
  if (!resendKey) throw new Error('RESEND_API_KEY missing in .env');

  const resp = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${resendKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from: 'Joy PeopleHR <noreply@joypeoplehr.com>',
      to: ['dharun@joyglobalcorp.com'],
      subject: 'Joy Corporate Solutions — Demo Pack: Monthly & Weekly Attendance Reports (Dec 2026)',
      html: `
        <div style="font-family: Arial, sans-serif; color: #0f172a; line-height: 1.55;">
          <h2 style="margin-bottom: 6px;">Joy Corporate Solutions — Monthly &amp; Weekly Attendance Demo Pack (Dec 2026)</h2>
          <p>Hi Dharun,</p>
          <p>Please find attached the complete, verified attendance reports for your demo:</p>
          <ul>
            <li><b>Monthly Excel (01–16 Dec 2026, ${wbM.worksheets.length} sheets):</b> ${mSummary}</li>
            <li><b>Weekly Excel (10–16 Dec 2026, ${wbW.worksheets.length} sheets):</b> ${wSummary}</li>
            <li><b>Master PDF (01–16 Dec 2026):</b> Executive Summary, Date-Wise, Department-Wise, Employee ID-Wise &amp; Daily In/Out Log</li>
          </ul>
          <p>All workbooks include Overview &amp; Hierarchy, Date Summary, Employee ID-Wise Attendance Matrix, Daily In/Out Log (12-hr IST), Raw Punches, Employee ID Summary, and individual Department sheets.</p>
          <p>Best regards,<br/><b>JOY PeopleHR</b></p>
        </div>
      `,
      attachments: [
        {
          filename: 'Joy_Corporate_Monthly_Attendance_Report_Dec_2026.xlsx',
          content: fs.readFileSync(monthlyFile).toString('base64'),
        },
        {
          filename: 'Joy_Corporate_Weekly_Attendance_Report_10_16_Dec_2026.xlsx',
          content: fs.readFileSync(weeklyFile).toString('base64'),
        },
        {
          filename: 'Joy_Corporate_Attendance_Report_Dec_2026.pdf',
          content: pdfBytes.toString('base64'),
        },
      ],
    }),
  });

  const json = await resp.json();
  console.log('Resend status:', resp.status, json);
  if (!resp.ok) throw new Error(`Resend failed: ${JSON.stringify(json)}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
