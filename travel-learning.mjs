// Shared SQLite/D1 implementation. No employer-specific rates or default locations.
const fields={
 travel:{table:'travel_entries',keys:['date','origin','destination','purpose','miles','rate','status','claimed','idp_linked']},
 cpd:{table:'cpd_entries',keys:['date','title','category','hours','status','notes']}
};
const status=new Set(['Booked','Completed','Cancelled']);
const text=(v,max=1000)=>{if(typeof v!=='string'||v.length>max)throw Error('Invalid text field');return v.trim();};
const amount=v=>{if(typeof v!=='number'||!Number.isFinite(v)||v<0||v>1000000)throw Error('Invalid nonnegative number');return v;};
const flag=v=>{if(typeof v!=='boolean')throw Error('Expected a boolean');return Number(v);};
function clean(kind,a){
 const date=text(a.date,10);if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(Date.parse(date))||new Date(date).toISOString().slice(0,10)!==date)throw Error('Invalid date');
 if(!status.has(a.status))throw Error('Invalid status');
 if(kind==='travel'){
  const origin=text(a.origin),destination=text(a.destination);if(!origin||!destination)throw Error('Origin and destination required');
  return {date,origin,destination,purpose:text(a.purpose??''),miles:amount(a.miles),rate:a.rate==null?null:amount(a.rate),status:a.status,claimed:flag(a.claimed??false),idp_linked:flag(a.idp_linked??false)};
 }
 const title=text(a.title);if(!title)throw Error('Title required');
 return {date,title,category:text(a.category??'Other',100),hours:amount(a.hours),status:a.status,notes:text(a.notes??'',8000)};
}
export function travelLearning(db,owner){
 const sql=(s,...args)=>db.prepare(s).bind(...args);
 const spec=kind=>{if(!Object.hasOwn(fields,kind))throw Error('Unknown content type');return fields[kind];};
 async function list(kind){const {table}=spec(kind);const {results}=await sql('SELECT * FROM '+table+' WHERE owner_id=?1 ORDER BY date DESC,id LIMIT 5001',owner).all();if(results.length>5000)throw Error('Too many records');return results.map(({owner_id,...r})=>r);}
 async function save(kind,a){
  const {table,keys}=spec(kind),v=clean(kind,a),id=a.id??crypto.randomUUID();if(typeof id!=='string'||!id||id.length>100)throw Error('Invalid ID');
  const old=await sql('SELECT version FROM '+table+' WHERE owner_id=?1 AND id=?2',owner,id).first();
  if(old){if(a.expected_version!==old.version)throw Error('Conflict: refresh record');
   const stmt=sql('UPDATE '+table+' SET '+keys.map(k=>k+'=?').join(',')+',version=CASE WHEN version=? THEN version+1 ELSE NULL END WHERE owner_id=? AND id=?',...keys.map(k=>v[k]),old.version,owner,id);
   await db.batch([stmt]);
  }else{if(a.expected_version!=null&&a.expected_version!==0)throw Error('Conflict: record no longer exists');await sql('INSERT INTO '+table+'(owner_id,id,'+keys.join(',')+') VALUES('+Array(keys.length+2).fill('?').join(',')+')',owner,id,...keys.map(k=>v[k])).run();}
  return {id,version:old?old.version+1:1,...v};
 }
 async function remove(kind,id,version){const {table}=spec(kind);const r=await sql('DELETE FROM '+table+' WHERE owner_id=?1 AND id=?2 AND version=?3',owner,id,version).run();if(!r.meta?.changes&&!r.changes)throw Error('Conflict: record missing or changed');return {deleted:id};}
 async function learning(){const [items,travel]=await Promise.all([list('cpd'),list('travel')]);return {items,site_visits:travel.filter(r=>r.idp_linked&&r.status!=='Cancelled')};}
 return {list,save,remove,learning};
}
