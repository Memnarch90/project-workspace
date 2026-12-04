// All mutations run in a single SQLite or D1 batch. Only the browser can approve.
const tables = [
 'travel_entries','cpd_entries','mileage_settings','task_people','meeting_people','people_interactions',
 'note_meetings','note_images','note_revisions','note_pages','note_blobs','note_layout',
 'knowledge_revisions','knowledge_proposals','task_focus','task_focus_exclusions','todo_items',
 'workspace_documents','risks','project_information','workspace_recovery','people','operations','audit_events'
];
const ownerTables = [...tables,'note_folders','tasks','projects'];
const warning = 'Permanent deletion of live content and in-app recovery history. External backups, browser copies and hosting-provider retention are outside this reset.';
const revision = '(SELECT COALESCE(MAX(seq),0) FROM audit_events WHERE owner_id=?1)';
const expiresAfter = 10 * 60 * 1000;

export function workspaceReset(db, owner) {
 const sql = (query,...args) => db.prepare(query).bind(...args);
 const get = operation => sql('SELECT * FROM workspace_reset_requests WHERE owner_id=?1 AND operation_id=?2',owner,operation).first();
 const countQueries = Object.fromEntries(ownerTables.map(table=>[table, 'FROM '+table+' WHERE owner_id=?1']));
 countQueries.workstreams = 'FROM workstreams WHERE project_id IN(SELECT id FROM projects WHERE owner_id=?1)';
 countQueries.dependencies = 'FROM dependencies WHERE task_id IN(SELECT id FROM tasks WHERE owner_id=?1)';
 // Historical imports have no owner column. A mixed-owner database cannot safely wipe unscoped import provenance.
 const importsSafe = '(NOT EXISTS(SELECT 1 FROM source_files) OR (' +
  ownerTables.map(table=>'NOT EXISTS(SELECT 1 FROM '+table+' WHERE owner_id<>?1)').join(' AND ') + '))';
 const countSQL = Object.entries(countQueries).map(([table,query])=>"'"+table+"',(SELECT COUNT(*) "+query+")");
 countSQL.push("'source_records',(SELECT COUNT(*) FROM source_records)","'source_files',(SELECT COUNT(*) FROM source_files)");
 // Split JSON construction to respect SQLite's function-argument limit on older runtimes.
 const countExpression = 'json_patch(json_object('+countSQL.slice(0,20).join(',')+'),json_object('+countSQL.slice(20).join(',')+'))';
 const current = 'cursor='+revision+' AND counts_json='+countExpression;
 function display(row) {
  return {operation_id:row.operation_id,client_id:row.client_id,counts:JSON.parse(row.counts_json),
   expires_at:new Date(row.expires_at).toISOString(),approved:row.approved_at!==null,reset:row.consumed_at!==null,warning};
 }
 async function preview(client, operation) {
  const now = Date.now();
  await db.batch([
   sql('DELETE FROM workspace_reset_requests WHERE owner_id=?1 AND consumed_at IS NULL AND expires_at<=?2',owner,now),
   sql('INSERT INTO workspace_reset_requests(owner_id,operation_id,client_id,cursor,counts_json,expires_at) '+
    'SELECT ?1,?2,?3,'+revision+','+countExpression+',?4 WHERE '+importsSafe+
    ' ON CONFLICT(owner_id,operation_id) DO NOTHING',owner,operation,client,now+expiresAfter)
  ]);
  const row = await get(operation);
  if(!row || row.client_id!==client)throw Error('Reset preview unavailable. Use a new operation ID; imported records require a single-owner database.');
  return display(row);
 }
 async function pending() {
  const {results} = await sql('SELECT * FROM workspace_reset_requests WHERE owner_id=?1 AND consumed_at IS NULL AND expires_at>?2 ORDER BY expires_at DESC LIMIT 25',owner,Date.now()).all();
  return results.map(display);
 }
 async function approve(operation, confirmation) {
  if(confirmation!=='RESET WORKSPACE')throw Error('Type RESET WORKSPACE to approve the displayed request.');
  const now=Date.now();
  const {meta} = await sql('UPDATE workspace_reset_requests SET approved_at=?3 WHERE owner_id=?1 AND operation_id=?2 AND consumed_at IS NULL AND expires_at>?3 AND '+current,
   owner,operation,now).run();
  if(!meta.changes)throw Error('Conflict: request expired or the workspace changed. Generate a new preview.');
  return {approved:true};
 }
 async function wipe(client, operation) {
  const row = await get(operation);
  if(!row || row.client_id!==client)throw Error('Generate a preview using this connector and operation ID.');
  if(row.consumed_at!==null)return {reset:true,replayed:true};
  if(row.approved_at===null || row.expires_at<=Date.now())throw Error('Approval in the signed-in workspace is required.');
  const now=Date.now();
  // The guarded insert always attempts a row, even if a competing reset removed this request.
  // A false condition supplies NULL to a NOT NULL column and rolls back the batch.
  const statements = [
   sql("INSERT INTO audit_events(owner_id,entity_type,entity_id,action,actor,at,after_json,operation_id) "+
    "VALUES(?1,'workspace','reset','reset','connector:'||?3,?5,CASE WHEN EXISTS(SELECT 1 FROM workspace_reset_requests "+
    'WHERE owner_id=?1 AND operation_id=?2 AND client_id=?3 AND approved_at IS NOT NULL AND consumed_at IS NULL AND expires_at>?4 AND '+
    current+' AND '+importsSafe+") THEN '{}' ELSE NULL END,?2)",owner,operation,client,now,new Date(now).toISOString()),
   sql("UPDATE workspace_reset_requests SET consumed_at=?3,counts_json='{}' WHERE owner_id=?1 AND operation_id=?2",owner,operation,now),
   sql('DELETE FROM source_records'),sql('DELETE FROM source_files'),
   sql('DELETE FROM dependencies WHERE task_id IN(SELECT id FROM tasks WHERE owner_id=?1)',owner),
   ...tables.filter(table=>table!=='audit_events').map(table=>sql('DELETE FROM '+table+' WHERE owner_id=?1',owner)),
   sql('DELETE FROM audit_events WHERE owner_id=?1 AND seq<'+revision,owner),
   sql("DELETE FROM note_folders WHERE owner_id=?1 AND kind='section'",owner),
   sql('DELETE FROM note_folders WHERE owner_id=?1',owner),
   sql('UPDATE tasks SET milestone_id=NULL WHERE owner_id=?1',owner),
   sql('DELETE FROM tasks WHERE owner_id=?1',owner),
   sql('DELETE FROM workstreams WHERE project_id IN(SELECT id FROM projects WHERE owner_id=?1)',owner),
   sql('DELETE FROM projects WHERE owner_id=?1',owner),
   sql('DELETE FROM workspace_reset_requests WHERE owner_id=?1 AND operation_id<>?2 AND consumed_at IS NULL',owner,operation)
  ];
  try { await db.batch(statements); }
  catch (error) {
   const latest=await get(operation);
   if(latest?.client_id===client&&latest.consumed_at!==null)return {reset:true,replayed:true};
   throw Error('Conflict: reset could not run. Check for workspace changes and request a new preview.',{cause:error});
  }
  return {reset:true};
 }
 return {preview,pending,approve,wipe};
}
