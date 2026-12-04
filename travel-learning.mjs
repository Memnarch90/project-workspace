import {workspaceMutation} from './workspace-mutation.mjs';
// Shared SQLite/D1 implementation. No employer-specific rates or default locations.
const fields={
 travel:{table:'travel_entries',keys:['date','origin','destination','purpose','miles','rate','status','claimed','idp_linked']},
 cpd:{table:'cpd_entries',keys:['date','title','category','hours','status','notes']}
};
const status=new Set(['Booked','Completed','Cancelled']);
const text=(v,max=1000)=>{if(typeof v!=='string'||v.length>max)throw Error('Invalid text field');return v.trim();};
const amount=v=>{if(typeof v!=='number'||!Number.isFinite(v)||v<0||v>1000000)throw Error('Invalid nonnegative number');return v;};
const flag=v=>{if(typeof v!=='boolean')throw Error('Expected a boolean');return Number(v);};
export function validateTravelLearning(kind,a){
 const date=text(a.date,10);if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(Date.parse(date))||new Date(date).toISOString().slice(0,10)!==date)throw Error('Invalid date');
 if(date<'1900-01-01'||!status.has(a.status))throw Error('Invalid status');
 if(kind==='travel'){
  const origin=text(a.origin),destination=text(a.destination);if(!origin||!destination)throw Error('Origin and destination required');
  if(a.claimed&&a.status!=='Completed')throw Error('Only completed journeys can be claimed');
  return {date,origin,destination,purpose:text(a.purpose??''),miles:amount(a.miles),rate:a.rate==null?null:amount(a.rate),status:a.status,claimed:flag(a.claimed??false),idp_linked:flag(a.idp_linked??false)};
 }
 const title=text(a.title);if(!title)throw Error('Title required');
 return {date,title,category:text(a.category??'',100)||'Other',hours:amount(a.hours),status:a.status,notes:text(a.notes??'',8000)};
}
export function travelLearning(db,owner){
 const sql=(query,...args)=>db.prepare(query).bind(...args);
 const spec=kind=>{if(!Object.hasOwn(fields,kind))throw Error('Unknown content type');return fields[kind];};
 async function list(kind){
  const {table}=spec(kind);
  const {results}=await sql('SELECT * FROM '+table+' WHERE owner_id=?1 ORDER BY date DESC,id LIMIT 5001',owner).all();
  if(results.length>5000)throw Error('Too many records');
  return results.map(({owner_id,...row})=>row);
 }
 async function settings(){
  return await sql('SELECT currency,default_rate,version FROM mileage_settings WHERE owner_id=?1',owner).first()||
   {currency:'EUR',default_rate:null,version:0};
 }
 async function saveSettings(input,actor){
  const {currency,expected_version,operation_id}=input;
  if(typeof currency!=='string'||!/^[A-Z]{3}$/.test(currency))throw Error('Enter a three-letter currency code.');
  if(!Number.isInteger(expected_version)||expected_version<0)throw Error('A current settings version is required.');
  const default_rate=input.default_rate==null?null:amount(input.default_rate);
  return workspaceMutation(db,owner,actor,'save_mileage_settings',{currency,default_rate,expected_version},operation_id,async()=>({
   entity:'mileage_settings',id:'mileage',result:{currency,default_rate,version:expected_version+1},
   guard:'COALESCE((SELECT version FROM mileage_settings WHERE owner_id=?1),0)=?5',params:[expected_version],
   statements:[sql('INSERT INTO mileage_settings(owner_id,currency,default_rate,version) VALUES(?,?,?,1) ON CONFLICT(owner_id) DO UPDATE SET currency=excluded.currency,default_rate=excluded.default_rate,version=mileage_settings.version+1',owner,currency,default_rate)]
  }));
 }
 async function save(kind,input,actor){
  const {table,keys}=spec(kind);
  const expected=input.expected_version??0;
  if(!Number.isInteger(expected)||expected<0)throw Error('A valid record version is required.');
  if(input.id!==undefined&&(typeof input.id!=='string'||!input.id||input.id.length>100)||expected&&!input.id)throw Error('Invalid record ID.');
  const cleaned=validateTravelLearning(kind,input);
  return workspaceMutation(db,owner,actor,'save_'+kind,{id:input.id??null,expected,...cleaned,default_rate:kind==='travel'&&input.rate===undefined},input.operation_id,async()=>{
   const id=input.id??crypto.randomUUID();
   const values={...cleaned};
   if(kind==='travel'&&input.rate===undefined&&!expected)values.rate=(await settings()).default_rate;
   const statement=expected
    ?sql('UPDATE '+table+' SET '+keys.map(key=>key+'=?').join(',')+',version=version+1 WHERE owner_id=? AND id=?',...keys.map(key=>values[key]),owner,id)
    :sql('INSERT INTO '+table+'(owner_id,id,'+keys.join(',')+') VALUES('+Array(keys.length+2).fill('?').join(',')+')',owner,id,...keys.map(key=>values[key]));
   return {entity:kind,id,result:{id,version:expected+1,...values},statements:[statement],
    guard:'COALESCE((SELECT version FROM '+table+' WHERE owner_id=?1 AND id=?5),0)=?6',params:[id,expected]};
  });
 }
 async function learning(){
  const [items,travel]=await Promise.all([list('cpd'),list('travel')]);
  const completed=items.filter(row=>row.status==='Completed');
  const hours_by_category=Object.fromEntries([...new Set(completed.map(row=>row.category))].map(category=>[category,completed.filter(row=>row.category===category).reduce((sum,row)=>sum+row.hours,0)]));
  return {items,site_visits:travel.filter(row=>row.idp_linked&&row.status!=='Cancelled'),completed_hours:completed.reduce((sum,row)=>sum+row.hours,0),hours_by_category};
 }
 return {list,save,settings,saveSettings,learning};
}
