// Destructive tools operate only on the authenticated owner's workspace.
const tables=['travel_entries','cpd_entries','task_people','meeting_people','people_interactions','note_meetings','note_images','note_revisions','note_pages','note_folders','note_blobs','note_layout','knowledge_revisions','knowledge_proposals','task_focus','todo_items','workspace_documents','risks','project_information','workspace_recovery','people','operations','audit_events','tasks','projects'];
const extra=['dependencies','source_records','source_files','workstreams'];
export async function previewReset(db,owner){
 const statements=tables.map(t=>db.prepare('SELECT COUNT(*) AS n FROM '+t+' WHERE owner_id=?1').bind(owner));
 const result=await db.batch(statements);
 return {counts:Object.fromEntries(tables.map((t,i)=>[t,result[i].results[0].n])),also_removes:extra,warning:'Permanent deletion of live content and in-app recovery history. External backups, OAuth credentials and provider retention are not erased.'};
}
export async function resetWorkspace(db,owner,{confirmation,operation_id}){
 if(confirmation!=='WIPE ALL WORKSPACE CONTENT')throw Error('Explicit owner confirmation required');
 if(typeof operation_id!=='string'||operation_id.length<8||operation_id.length>100)throw Error('Unique operation ID required');
 const sql=(s,...a)=>db.prepare(s).bind(...a);
 const prior=await sql('SELECT operation_id FROM workspace_reset_receipts WHERE owner_id=?1 AND operation_id=?2',owner,operation_id).first();
 if(prior)return {reset:true,replayed:true};
 // The schema is single-owner. Abort atomically if any other owner has content, since import provenance is not owner-scoped.
 const guard=tables.map(t=>'NOT EXISTS(SELECT 1 FROM '+t+' WHERE owner_id<>?1)').join(' AND ');
 const statements=[sql('INSERT INTO workspace_reset_receipts(owner_id,operation_id) VALUES(CASE WHEN '+guard+' THEN ?1 ELSE NULL END,?2)',owner,operation_id),
 sql('DELETE FROM source_records'),sql('DELETE FROM source_files'),
 sql('DELETE FROM dependencies WHERE task_id IN (SELECT id FROM tasks WHERE owner_id=?1) OR prerequisite_id IN (SELECT id FROM tasks WHERE owner_id=?1)',owner),
 sql('UPDATE tasks SET milestone_id=NULL WHERE owner_id=?1',owner),
 ...tables.filter(t=>t!=='projects').map(t=>sql('DELETE FROM '+t+' WHERE owner_id=?1',owner)),
 sql('DELETE FROM workstreams WHERE project_id IN(SELECT id FROM projects WHERE owner_id=?1)',owner),
 sql('DELETE FROM projects WHERE owner_id=?1',owner),
 sql("INSERT INTO audit_events(owner_id,entity_type,entity_id,action,actor,at,before_json,after_json,operation_id) VALUES(?1,'workspace','reset','reset','owner-authorized',?2,NULL,'{}',?3)",owner,new Date().toISOString(),operation_id)];
 await db.batch(statements);return {reset:true};
}
