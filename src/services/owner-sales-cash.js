'use strict';
const {dashboardUtilityRows,isAdvanceRepaymentUtility}=require('./dashboard-expenses');
const {paidPayrollCashSummary}=require('./payroll-cash-reconciliation');
function jakartaToday(){const p=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Jakarta',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()).map(x=>[x.type,x.value]));return `${p.year}-${p.month}-${p.day}`;}
// Sales-derived cash, not a bank feed. Owner-funded purchases and repayments
// must not both be charged to the sales cash pool. Historical ambiguous matches
// are exposed for review; never mutate or infer a link here.
function calculateSalesCash({sales,utilities,payroll,entries,from,to}){
 const normal=utilities.filter(u=>!u.allowance_offset&&!isAdvanceRepaymentUtility(u)&&u.funding_source!=='OWNER_ADVANCE');
 const utilityNet=normal.reduce((n,u)=>n+(u.type==='DEBIT'?1:-1)*Number(u.amount),0);
 const sum=type=>entries.filter(e=>e.entry_type===type).reduce((n,e)=>n+Number(e.amount),0);
 const repayments=entries.filter(e=>e.entry_type==='ADVANCE_REPAYMENT');
 const linkedIds=new Set(repayments.filter(e=>e.utility_id!=null).map(e=>String(e.utility_id)));
 const unlinked=repayments.filter(e=>e.utility_id==null);
 const unmatched=utilities.filter(u=>isAdvanceRepaymentUtility(u)&&!linkedIds.has(String(u.id)));
 const possibleDuplicates=unlinked.filter(e=>normal.some(u=>u.type==='DEBIT'&&u.date===e.entry_date&&Number(u.amount)===Number(e.amount)));
 const linkedMismatch=repayments.filter(e=>e.utility_id!=null&&!utilities.some(u=>String(u.id)===String(e.utility_id)&&u.type==='DEBIT'&&Number(u.amount)===Number(e.amount)&&u.date===e.entry_date));
 const advanceRepayments=sum('ADVANCE_REPAYMENT'),profitPayout=sum('PROFIT_PAYOUT'),capitalReturn=sum('CAPITAL_RETURN'),ownerLoans=sum('LOAN'),ownerLoanRepayments=sum('LOAN_REPAYMENT');
 const salesTotal=Number(sales.cash||0)+Number(sales.qris||0);
 const operatingCash= salesTotal-utilityNet-payroll.extraCash;
 return {from,to,salesCash:Number(sales.cash||0),salesQris:Number(sales.qris||0),salesTotal,utilityNet,payrollCash:payroll.extraCash,operatingCash,advanceRepayments,profitPayout,capitalReturn,ownerLoans,ownerLoanRepayments,
  balance:operatingCash-advanceRepayments-profitPayout-capitalReturn-ownerLoans+ownerLoanRepayments,
  review:{unlinkedRepayments:unlinked.map(e=>e.id),unmatchedRepaymentUtilities:unmatched.map(u=>u.id),possibleDuplicates:possibleDuplicates.map(e=>e.id),linkedMismatch:linkedMismatch.map(e=>e.id),payrollUnreviewed:payroll.unreviewed||[],unclassifiedOwnerAdvances:entries.filter(e=>e.entry_type==='ADVANCE'&&!e.restock_event_id&&!e.utility_id).map(e=>e.id)}};
}
function ownerSalesCashSummary(db,to=jakartaToday()){
 const sales=db.prepare(`SELECT MIN(date) AS first_sale,
   COALESCE(SUM(grand_total) FILTER (WHERE payment_method='CASH'),0) AS cash,
   COALESCE(SUM(grand_total) FILTER (WHERE payment_method='QRIS'),0) AS qris
   FROM transactions WHERE payment_status='PAID' AND date<=?`).get(to);
 // First paid sale to today: same sales basis and payroll reconciliation as Dashboard.
 // No sales yet: do not fabricate a sales-derived balance from pre-opening transactions.
 if(!sales.first_sale)return calculateSalesCash({sales,utilities:[],payroll:{extraCash:0,unreviewed:[]},entries:[],from:null,to});
 const from=sales.first_sale;
 const utilities=dashboardUtilityRows(db,from,to);
 const payroll=paidPayrollCashSummary(db,from,to);
 const entries=db.prepare(`SELECT id,entry_type,amount,utility_id,restock_event_id,TO_CHAR(entry_date,'YYYY-MM-DD') AS entry_date
   FROM owner_financial_entries WHERE entry_date BETWEEN ? AND ? ORDER BY entry_date,id`).all(from,to);
 return calculateSalesCash({sales,utilities,payroll,entries,from,to});
}
module.exports={ownerSalesCashSummary,calculateSalesCash,jakartaToday};
