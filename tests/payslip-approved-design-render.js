'use strict';
// Required real-engine check before deploy, independent of production DB.
// Usage: npm run test:payslip-design -- ./payslip-simulasi.pdf
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {generatePayslipPdf,summaryRows}=require('../src/services/payslip');
const sample=require('./fixtures/payslip-approved-design');
(async()=>{
  const expected=summaryRows(sample);
  assert.deepEqual([expected.gross,expected.total,expected.net],[620000,206250,413750]);
  const pdf=await generatePayslipPdf(sample,{simulation:true});
  const raw=pdf.toString('latin1');
  assert.ok(raw.startsWith('%PDF-')&&raw.includes('%%EOF'));
  assert.equal((raw.match(/\/Type\s*\/Page\b/g)||[]).length,4,'Approved example should have exactly four pages');
  for(const font of ['Helvetica','Helvetica-Bold'])assert.ok(new RegExp('/BaseFont\\s*/'+font+'\\b').test(raw),'Missing '+font);
  assert.match(raw,/\/Subtype\s*\/Image\b/,'Logo image must be embedded');
  const output=process.argv[2]||'payslip-simulasi.pdf';
  fs.writeFileSync(output,pdf);
  console.log('PASS real PDFKit structural render: '+output+' (4 pages). Open and visually compare it to the approved example before deployment.');
})().catch(e=>{console.error(e);process.exitCode=1;});
