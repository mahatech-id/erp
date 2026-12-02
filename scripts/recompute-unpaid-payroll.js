// One-time post-migration run for previously saved payroll. Dry-run unless --apply.
// Usage: DATABASE_URL=... node scripts/recompute-unpaid-payroll.js [--apply]
process.env.TZ = 'Asia/Jakarta';
const { db } = require('../src/db');
const { computePayrollForEmployee } = require('../src/services/payroll');
const apply = process.argv.includes('--apply');
const payrolls = db.prepare("SELECT * FROM payroll WHERE status NOT IN ('PAID','CANCELED') ORDER BY id ASC").all();
let changed = 0;
for (const row of payrolls) {
  const n = computePayrollForEmployee({employeeId:row.employee_id,periodStart:row.period_start,periodEnd:row.period_end});
  const columns = [['base_total','baseTotal'],['meal_total','mealTotal'],['transport_total','transportTotal'],
    ['bonus_total','bonusTotal'],['overtime_total','overtimeTotal'],['late_deduction_total','lateDeductionTotal'],
    ['utilities_deduction_total','utilitiesDeductionTotal'],['net_pay','netPay']];
  const diff = columns.filter(([column,key])=>Math.abs(Number(row[column]||0)-Number(n[key]||0))>0.01);
  if (!diff.length) continue;
  changed++;
  console.log(`Payroll #${row.id} ${row.status} employee=${row.employee_id}: ` + diff.map(([column,key])=>`${column} ${row[column]} -> ${n[key]}`).join('; '));
  if (apply) {
    db.prepare(`UPDATE payroll SET base_total=?, meal_total=?, transport_total=?, bonus_total=?, overtime_total=?,
       late_deduction_total=?, utilities_deduction_total=?, net_pay=?,
       status='PENDING_APPROVAL' WHERE id=? AND status NOT IN ('PAID','CANCELED')`).run(
      n.baseTotal,n.mealTotal,n.transportTotal,n.bonusTotal,n.overtimeTotal,n.lateDeductionTotal,n.utilitiesDeductionTotal,n.netPay,row.id);
  }
}
console.log(`${changed} payroll berbeda. Mode: ${apply?'UPDATE (PAID tidak disentuh)':'DRY RUN / tidak ada perubahan'}.`);
