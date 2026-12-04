import {digest} from './note-storage.mjs';

// A receipt and its guarded mutation commit together. Reusing an ID with different input fails.
export async function workspaceMutation(db,owner,actor,action,input,operation,build){
 if(typeof operation!=='string'||operation.length<8||operation.length>100)throw Error('Use an operation ID of 8–100 characters.');
 const sql=(query,...args)=>db.prepare(query).bind(...args);
 const fingerprint=await digest(JSON.stringify([actor,action,input]));
 async function replay(){
  const row=await sql('SELECT fingerprint,result_json FROM operations WHERE owner_id=?1 AND operation_id=?2',owner,operation).first();
  if(!row)return;
  if(row.fingerprint!==fingerprint)throw Error('Conflict: operation ID already in use.');
  return JSON.parse(row.result_json);
 }
 const prior=await replay();
 if(prior)return prior;
 const {entity,id,result,statements,guard='1',params=[]}=await build(sql);
 const saved=JSON.stringify(result);
 const receipt=sql('INSERT INTO operations(owner_id,operation_id,fingerprint,result_json) VALUES(?1,?2,?3,CASE WHEN '+guard+' THEN ?4 ELSE NULL END)',owner,operation,fingerprint,saved,...params);
 const audit=sql('INSERT INTO audit_events(owner_id,entity_type,entity_id,action,actor,at,after_json,operation_id) VALUES(?,?,?,?,?,?,?,?)',
  owner,entity,id,action,actor,new Date().toISOString(),saved,operation);
 try{await db.batch([receipt,...statements,audit]);}
 catch(error){
  const retry=await replay();
  if(retry)return retry;
  throw Error('Conflict: the record changed or is still referenced. Refresh and retry.',{cause:error});
 }
 return result;
}
