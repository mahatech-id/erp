/**
 * Regression for production MODULE_NOT_FOUND:
 *   /var/task/node_modules/pdfkit/js/standard-fonts/Helvetica.cjs
 * In Vercel, package contents are traced into the Function by vercel.json.
 * This test validates the dependency and renders an actual PDF after npm install.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const config = require(path.join(root, 'vercel.json'));
const proConfig = require(path.join(root, 'vercel.pro.json'));
for (const [name, current] of [['vercel.json',config],['vercel.pro.json',proConfig]]) {
  assert.ok(current.functions?.['src/server.js']?.includeFiles?.includes('node_modules/pdfkit/js/standard-fonts/**'),
    `${name} must bundle PDFKit font metrics in Express Function`);
  assert.ok(!current.rewrites, `${name} should not change Express request paths`);
}
const pdfkitEntry = path.join(root, 'node_modules', 'pdfkit', 'js', 'pdfkit.js');
if (!fs.existsSync(pdfkitEntry)) {
  console.log('SKIP real PDFKit smoke test: node_modules not installed in this source-only workspace');
} else {
  for (const font of ['Helvetica','Helvetica-Bold']) {
    const file = path.join(root, 'node_modules', 'pdfkit', 'js', 'standard-fonts', `${font}.cjs`);
    assert.ok(fs.existsSync(file), `Missing PDFKit runtime font asset: ${file}`);
  }
  const { generatePayslipPdf } = require('../src/services/payslip');
  (async () => {
    const pdf = await generatePayslipPdf({
      employeeName:'Test Payslip', periodStart:'2026-10-01', periodEnd:'2026-10-31', status:'APPROVED',
      workedDays:1, baseDailyRate:100000, baseTotal:100000,
      mealTotal:10000, transportTotal:5000, bonusTotal:0, overtimeTotal:10000, overtimeRatePerHour:10000,
      totalActualMinutes:570, totalLateMinutes:15, totalCreditedMinutes:555,
      totalRegularMinutes:480, totalOvertimeMinutes:75, overtimePaidMinutes:60,
      lateDeductionTotal:0, utilitiesDeductionTotal:25000, netPay:100000,
      utilityDeductionItems:[
        {date:'2026-10-07',category:'Kasbon',description:'Kasbon test',amount:20000},
        {date:'2026-10-13',category:'Utilities',description:'Biaya test',amount:5000}
      ],
      dailyBreakdown:[{date:'2026-10-07',checkIn:'13:45:00',checkOut:'23:15:00',status:'LATE',actualMinutes:570,lateMinutes:15,creditedMinutes:555,regularMinutes:480,overtimeEligibleMinutes:75,overtimePaidMinutes:60}]
    });
    assert.ok(pdf.length > 2000, 'Actual PDF buffer unexpectedly small');
    assert.equal(pdf.subarray(0,5).toString('ascii'), '%PDF-', 'Missing PDF magic header');
    assert.ok(pdf.toString('latin1').includes('%%EOF'), 'PDF did not complete');
    console.log('PASS real PDFKit Helvetica/Helvetica-Bold rendering and itemized payslip PDF');
  })().catch(err => { console.error(err); process.exitCode=1; });
}
