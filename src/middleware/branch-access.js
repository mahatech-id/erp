'use strict';
const { db }=require('../db');
const { runBranch }=require('../db/branch-context');
const { getBranch }=require('../services/branches');
function principal(req){
 const s=req.session;if(!s?.userId||!s.branchCode)return null;
 const b=getBranch(s.branchCode);if(!b||!b.active)return null;
 const user=runBranch(b.schema_name,()=>db.prepare('SELECT u.id,u.username,u.active,u.role_id,u.employee_id,r.name AS role FROM users u JOIN roles r ON r.id=u.role_id WHERE u.id=? AND u.active=1').get(s.userId));
 if(!user||user.role!==s.roleName||String(user.role_id)!==String(s.roleId)||String(user.employee_id)!==String(s.employeeId))return null;
 if(user.role==='SUPERADMIN'&&(b.schema_name!=='public'||user.username!=='superadmin'))return null;
 return {...user,branch:b};
}
function requirePrincipal(req,res,next){try {const p=principal(req);if(!p)return res.status(401).json({error:'Sesi tidak valid. Login ulang.'});req.principal=p;next();}catch(e){next(e);}}
function requireSuperadmin(req,res,next){if(req.principal?.role!=='SUPERADMIN')return res.status(403).json({error:'Khusus SUPERADMIN'});next();}
function operationalScope(req,res,next){
 try {
 const p=principal(req);if(!p)return res.status(401).json({error:'Sesi tidak valid. Login ulang.'});req.principal=p;
 const header=req.get('X-Maha-Branch'), query=req.query.branch;
 if((query!==undefined&&typeof query!=='string')||(header&&query&&header!==query))return res.status(400).json({error:'Scope cabang ambigu'});
 const supplied=header||query;
 const superuser=p.role==='SUPERADMIN';
 if(!superuser&&supplied&&supplied!==p.branch.code)return res.status(403).json({error:'Cabang tidak diizinkan'});
 const code=superuser?supplied:p.branch.code;
 if(!code||code==='all')return res.status(400).json({error:'Pilih satu cabang untuk operasional'});
 const b=getBranch(code);if(!b||(!b.active&&(!superuser||req.method!=='GET')))return res.status(403).json({error:'Cabang tidak diizinkan'});
 req.branch=b;res.set('Cache-Control','private, no-store');
 if(req.path.startsWith('/admin/profit-sharing')&&(!superuser||b.schema_name!=='public'))return res.status(403).json({error:'Profit Sharing hanya SUPERADMIN pada Cabang Utama (staging)'});
 // Session identity remains immutable; shadow actor has same ID and role in each schema.
 return runBranch(b.schema_name,next);
 }catch(e){next(e);}
}
module.exports={principal,requirePrincipal,requireSuperadmin,operationalScope};
