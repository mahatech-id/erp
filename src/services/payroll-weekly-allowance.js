/**
 * Monthly salary uses calendar-month attendance, while meal/transport is earned
 * in Monday-Sunday workweeks from November 2026 onward (historical rules kept). A cross-month week is wholly assigned to its
 * payout month. The last workweek may be closed with monthly salary (without
 * a Monday advance). The closing date determines who owns each attendance day:
 * one day MUST NOT be granted to two payroll months.
 *
 * MAHADIMSUM confirmed the special October 2026 manual closure: the final
 * weekly payroll includes work through 31 October, not only through 26 Oct.
 * Thus Sep 29-30 carry into October (Sep closes Sep 28); Oct 27-31 do NOT
 * carry again into November. Future exceptional closures can be configured
 * without changing calculation formulas using the month-specific options.
 *
 * Qualifying days are actual Clock In records (not assumptions about Mondays).
 * This function is read-only: no Utilities or fictitious cash records created.
 */
const DAY_MS = 24 * 60 * 60 * 1000;
function parseDay(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(s))) throw new Error('Tanggal periode tunjangan tidak valid.');
  const d = new Date(`${s}T00:00:00.000Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0,10) !== s) throw new Error('Tanggal periode tunjangan tidak valid.');
  return d;
}
function iso(d) { return d.toISOString().slice(0,10); }
function addDays(d, count) { return new Date(d.getTime() + count * DAY_MS); }
// Verified payroll exception: October's last weekly allowance is settled at
// month-end with salary, rather than carrying Oct 27-31 to November.
const MANUAL_MONTH_END_CLOSURES = Object.freeze({ '2026-10':'2026-10-31' });
function monthKey(d) { return iso(d).slice(0,7); }
function lastMondayInMonth(d) {
  const last = new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,0));
  return addDays(last, -(last.getUTCDay()+6)%7);
}
const MONDAY_SUNDAY_START = "2026-11";
function closingDate(d, monthEndOverrides=MANUAL_MONTH_END_CLOSURES) {
  const month = monthKey(d);
  const lastDay = new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,0));
  const custom = monthEndOverrides[month];
  if (!custom) return month >= MONDAY_SUNDAY_START ? addDays(lastMondayInMonth(d),-1) : lastMondayInMonth(d);
  const date = parseDay(custom);
  if (monthKey(date) !== month || date > lastDay || date < (month >= MONDAY_SUNDAY_START ? addDays(lastMondayInMonth(d),-1) : lastMondayInMonth(d))) {
    throw new Error(`Penutupan tunjangan ${month} tidak valid.`);
  }
  return date;
}
function splitMonthWeeks(periodStart, periodEnd, opts={}) {
  const begin = parseDay(periodStart), end = parseDay(periodEnd);
  if (begin > end) throw new Error('Rentang tunjangan tidak valid.');
  const firstOfMonth = new Date(Date.UTC(begin.getUTCFullYear(), begin.getUTCMonth(), 1));
  const lastOfMonth = new Date(Date.UTC(begin.getUTCFullYear(), begin.getUTCMonth()+1, 0));
  const fullMonth = iso(begin) === iso(firstOfMonth) && iso(end) === iso(lastOfMonth);
  const monthEndOverrides=opts.monthEndOverrides||MANUAL_MONTH_END_CLOSURES;
  // Keep the approved historical September/October closures and ordinal labels.
  // From November, partial payroll uses the same calendar-week boundaries as
  // full monthly payroll; the payout Monday determines ownership across months.
  if (monthKey(begin)>=MONDAY_SUNDAY_START) {
    const groups=[];
    const multiMonth=monthKey(begin)!==monthKey(end);
    for(let month=firstOfMonth;month<=end;month=new Date(Date.UTC(month.getUTCFullYear(),month.getUTCMonth()+1,1))) {
      const prevMonth=new Date(Date.UTC(month.getUTCFullYear(),month.getUTCMonth()-1,1));
      let from=addDays(closingDate(prevMonth,monthEndOverrides),1);
      const closing=closingDate(month,monthEndOverrides);
      // October's confirmed month-end closure leaves Sunday Nov 1 as a
      // separate transition fragment. Do not add it to week 1 or lose it.
      let number=from.getUTCDay()===1?1:0;
      while(from<=closing) {
        const sunday=addDays(from,(7-from.getUTCDay())%7);
        const to=sunday>closing?closing:sunday;
        const clippedFrom=begin>from && begin.getUTCDate()!==1?begin:from;
        const clippedTo=end<to?end:to;
        if(clippedFrom<=clippedTo) groups.push({number:multiMonth?groups.length+1:number,from:iso(clippedFrom),to:iso(clippedTo)});
        number++;from=addDays(to,1);
      }
    }
    return groups;
  }
  if (!fullMonth) {
    // Nonmonthly custom payroll periods retain their own dates: never claim
    // adjacent months without a full-month salary period.
    const groups=[];
    for (let from=begin;from<=end;from=addDays(from,7)) {
      groups.push({number:groups.length+1, from:iso(from),to:iso(addDays(from,6)>end?end:addDays(from,6))});
    }
    return groups;
  }
  const prevMonth=new Date(Date.UTC(begin.getUTCFullYear(),begin.getUTCMonth()-1,1));
  const start=addDays(closingDate(prevMonth,monthEndOverrides),1);
  const closing=closingDate(begin,monthEndOverrides);
  const firstMonday=addDays(begin,(8-begin.getUTCDay())%7);
  const groups=[];
  let from=start;
  for (let n=1;n<=4&&from<=closing;n++) {
    const nextMonday=addDays(firstMonday,7*(n-1));
    const to=n===4 ? closing : (nextMonday>closing?closing:nextMonday);
    if (to<from) continue;
    groups.push({number:n,from:iso(from),to:iso(to)});
    from=addDays(to,1);
  }
  return groups;
}
function matchExplicitWeek(description) {
  const m=String(description||'').match(/\b(?:minggu|week|mg)\s*(?:ke[\s-]*)?(\d+)\b/i);
  return m?Number(m[1]):null;
}
/** Reads eligible weekly days, matches actual prepaid Utilities and returns earned amounts. */
function weeklyAllowanceStatement({db,employeeId,periodStart,periodEnd,mealRate,transportRate,bookedMealTotal,bookedTransportTotal,utilityItems=[],monthEndOverrides}) {
  const groups=splitMonthWeeks(periodStart,periodEnd,{monthEndOverrides});
  const start=groups[0]?.from||periodStart;
  const attendances=groups.length?db.prepare(`SELECT date, check_in FROM attendance
    WHERE employee_id = ? AND date BETWEEN ? AND ? ORDER BY date ASC`)
    .all(employeeId,start,periodEnd):[];
  const dates=new Set(attendances.filter(a=>a.check_in).map(a=>String(a.date).slice(0,10)));
  const rateMeal=Number(mealRate||0),rateTransport=Number(transportRate||0);
  const weeks=groups.map(g=>{
    const eligibleDays=Array.from(dates).filter(date=>date>=g.from&&date<=g.to).sort();
    return {...g,days:eligibleDays.length,dates:eligibleDays,meal:eligibleDays.length*rateMeal,
      transport:eligibleDays.length*rateTransport,total:eligibleDays.length*(rateMeal+rateTransport),
      paid:0,offsetPaid:0,payments:[]};
  }).filter(w=>w.number!==0||w.days>0||utilityItems.some(u=>matchExplicitWeek(`${u.category||''} ${u.description||''}`)===0));
  // Only actual TUNJANGAN DEBIT in this payroll month is a weekly prepayment.
  // Allocate explicit 'Minggu N' entries first; older entries with no week
  // reference are matched chronologically to the first eligible unassigned row.
  const prepaid=utilityItems.filter(u=>u.payrollKind==='TUNJANGAN'&&['DEBIT','PENYELESAIAN_TUNJANGAN'].includes(u.type)&&
    u.date>=periodStart&&u.date<=periodEnd&&Number(u.amount||0)>0)
    .sort((a,b)=>String(a.date).localeCompare(String(b.date))||Number(a.id||0)-Number(b.id||0));
  const unmatched=[];
  // Track each actual debit without guessing which week an unrelated refund
  // belongs to. The aggregate prepayment is always net of actual credits.
  const assignedDebits=new Map();
  const addPayment=(target,payment)=>{
    const amount=Number(payment.amount);
    target.paid+=amount;
    const isOffset=payment.type==='PENYELESAIAN_TUNJANGAN';
    if(isOffset) target.offsetPaid+=amount;
    target.payments.push({date:payment.date,amount,description:payment.description||'',...(isOffset?{method:'OFFSET',debtKind:payment.settledDebtKind}:{})});
    if(!isOffset && payment.id!=null) assignedDebits.set(String(payment.id),{week:target,remaining:amount});
  };
  for (const payment of prepaid) {
    const text=`${payment.category||''} ${payment.description||''}`;
    const n=matchExplicitWeek(text);
    const tagged=text.match(/\[(\d{4}-\d{2}-\d{2})\/(\d{4}-\d{2}-\d{2})\]/);
    // New entries carry exact calendar bounds. For custom payroll windows with
    // different week boundaries, don't guess the allocation by ordinal alone.
    const target=tagged?weeks.find(w=>w.from<=tagged[1]&&w.to>=tagged[2]):(n!=null?weeks.find(w=>w.number===n):null);
    if (target) {
      addPayment(target,payment);
    } else if(!tagged) unmatched.push(payment);
  }
  for (const payment of unmatched) {
    // Prefer normal numbered weeks for untagged legacy payments; the one-day
    // transition is never silently selected ahead of a normal week.
    const ordered=[...weeks.filter(w=>w.number!==0),...weeks.filter(w=>w.number===0)];
    const target=ordered.find(w=>w.total>0&&w.payments.length===0) || ordered.find(w=>w.total>0&&w.paid<w.total);
    if (target) {
      addPayment(target,payment);
    }
  }
  const refunds=utilityItems.filter(u=>u.payrollKind==='TUNJANGAN'&&u.type==='KREDIT'&&
    u.date>=periodStart&&u.date<=periodEnd&&Number(u.amount||0)<0);
  const prepaidGross=prepaid.reduce((s,u)=>s+Number(u.amount),0);
  const unallocatedPaid=prepaidGross-weeks.reduce((s,w)=>s+w.paid,0);
  let unallocatedRefund=0;
  for(const refund of refunds) {
    const amount=-Number(refund.amount);
    const linked=refund.relatedUtilityId!=null?assignedDebits.get(String(refund.relatedUtilityId)):null;
    const explicit=matchExplicitWeek(`${refund.category||''} ${refund.description||''}`);
    // A linked debit takes precedence over labels. Do not assign an unlinked
    // refund to a week without an explicit week reference.
    const target=linked?.week || (refund.relatedUtilityId==null&&explicit!=null?weeks.find(w=>w.number===explicit):null);
    const applied=target?Math.max(0,Math.min(amount,Math.max(0,target.paid-target.offsetPaid),linked?linked.remaining:Infinity)):0;
    if(applied>0) {
      target.paid-=applied;
      if(linked) linked.remaining-=applied;
      (target.refunds||=[]).push({date:refund.date,amount:applied,description:refund.description||''});
    }
    unallocatedRefund+=amount-applied;
  }
  const offsetTotal=prepaid.filter(u=>u.type==='PENYELESAIAN_TUNJANGAN').reduce((s,u)=>s+Number(u.amount),0);
  const offsetByKind={};
  for(const u of prepaid.filter(u=>u.type==='PENYELESAIAN_TUNJANGAN')) offsetByKind[u.settledDebtKind]=(offsetByKind[u.settledDebtKind]||0)+Number(u.amount);
  const refundTotal=refunds.reduce((s,u)=>s-Number(u.amount),0);
  const weeklyTotal=weeks.reduce((s,w)=>s+w.total,0);
  const prepaidTotal=offsetTotal+Math.max(0,prepaidGross-offsetTotal-refundTotal);
  const bookedTotal=Number(bookedMealTotal||0)+Number(bookedTransportTotal||0);
  weeks.forEach(w=>{w.status=w.offsetPaid>0?'Diselesaikan (kas / pelunasan utang)':w.paid>0?'Dibayar terpisah':w.refunds?.length?'Dikembalikan':w.total===0?'Tidak ada hak tunjangan':
    (w===weeks.at(-1)?'Belum dibayar - bersama gaji':'Belum tercatat dibayar');});
  return {weeks,weeklyTotal,prepaidTotal,prepaidGross,refundTotal,offsetTotal,offsetByKind,cashPaidTotal:Math.max(0,prepaidGross-offsetTotal-refundTotal),unallocatedRefund,unallocatedPaid,bookedTotal,
    variance:weeklyTotal-bookedTotal,remainingWeekly:weeklyTotal-prepaidTotal,
    priorMonthDates:weeks.flatMap(w=>w.dates.filter(d=>d<periodStart)),
    status:'TERHITUNG_DALAM_PAYROLL',
    note:'Hak tunjangan mengikuti hari hadir dalam siklus mingguan. Tunjangan lintas bulan masuk ke bulan pembayaran, bukan bulan asal. Tidak menciptakan transaksi Utilities.'};
}
module.exports={splitMonthWeeks,weeklyAllowanceStatement,closingDate};
