import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StdioClientTransport} from '@modelcontextprotocol/sdk/client/stdio.js';
import {knowledge} from '../knowledge.mjs';
import {sqliteAdapter} from '../sqlite-adapter.mjs';
import {workspace} from '../store.mjs';
import {travelLearning} from '../travel-learning.mjs';
import {deleteContent} from '../delete-content.mjs';
import {workspaceReset} from '../workspace-reset.mjs';
import {noteDocument,customNoteColourRule} from '../notes-model.mjs';

const schema=readFileSync(new URL('../schema.sql',import.meta.url),'utf8');
const migration=readFileSync(new URL('../migrations/0014-travel-learning-and-reset.sql',import.meta.url),'utf8');
const owner='synthetic-owner',actor='connector:alpha';
const fixture=(t,sql=schema)=>{
 const db=sqliteAdapter(':memory:');
 db.exec(sql);
 t.after(()=>db.close());
 return db;
};
const trip={date:'2026-12-04',status:'Completed',origin:'West studio',destination:'South workshop',purpose:'Site tour',miles:12.5,idp_linked:true};
const learning={date:'2026-12-05',title:'Fictional class',category:'Planning',hours:2.5,status:'Completed'};

test('migration is repeatable, preserves tasks and creates empty Travel and CPD tables',async t=>{
 const db=fixture(t,schema.slice(0,schema.indexOf('CREATE TABLE IF NOT EXISTS travel_entries')));
 const s=workspace(db,owner);
 const before=await s.write('create_task',{changes:{title:'Before migration'}},crypto.randomUUID(),actor);
 db.exec(migration);
 db.exec(migration);
 assert.equal((await s.getTask(before.record.id)).title,'Before migration');
 assert.deepEqual(await travelLearning(db,owner).list('travel'),[]);
 assert.equal((await travelLearning(db,owner).settings()).default_rate,null);
});

test('journeys, settings and CPD use scoped versions, safe retries and a deduplicated projection',async t=>{
 const db=fixture(t),travel=travelLearning(db,owner);
 await travel.saveSettings({currency:'EUR',default_rate:.4,expected_version:0,operation_id:'mileage-settings-1'},actor);
 const input={...trip,operation_id:'new-trip-1'};
 const [first,retry]=await Promise.all([travel.save('travel',input,actor),travel.save('travel',input,actor)]);
 assert.deepEqual(first,retry);assert.equal(first.rate,.4);
 assert.deepEqual(await travelLearning(db,'separate-owner').list('travel'),[]);
 await assert.rejects(()=>travel.save('travel',{...input,miles:99},actor),/operation ID/);
 await assert.rejects(()=>travel.save('travel',{...input,date:'2026-02-30',operation_id:'bad-date-0001'},actor),/Invalid date/);
 const activity=await travel.save('cpd',{...learning,operation_id:'cpd-create-1'},actor);
 const summary=await travel.learning();
 assert.deepEqual(summary.site_visits.map(row=>row.id),[first.id]);assert.equal(summary.hours_by_category.Planning,2.5);
 const edit={...input,id:first.id,expected_version:1,status:'Cancelled',rate:first.rate,operation_id:'travel-edit-1'};
 assert.equal((await travel.save('travel',edit,actor)).version,2);
 await assert.rejects(()=>travel.save('travel',{...edit,operation_id:'travel-edit-2'},actor),/Conflict/);
 assert.deepEqual((await travel.learning()).site_visits,[]);
 const remove={kind:'cpd',id:activity.id,expected_version:1,operation_id:'cpd-remove-1'};
 await assert.rejects(()=>deleteContent(db,'separate-owner',actor,remove),/Conflict/);
 const deleted=await deleteContent(db,owner,actor,remove);
 assert.deepEqual(await deleteContent(db,owner,actor,remove),deleted);
 assert.deepEqual((await travel.learning()).items,[]);
});

test('backup v6 restores travel, CPD, mileage settings and dated My Day exclusions',async t=>{
 const db=fixture(t),travel=travelLearning(db,owner);
 let day='2026-12-04';
 const s=workspace(db,owner,{today:()=>day});
 const write=(kind,input)=>s.write(kind,input,crypto.randomUUID(),actor);
 const task=(await write('create_task',{changes:{title:'Due today',due_date:day}})).record;
 assert.equal((await s.findTasks({view:'my_day'})).tasks.length,1);
 await write('set_focus',{task_id:task.id,selected:false});
 assert.equal((await s.getTask(task.id)).due_date,day);
 assert.equal((await s.findTasks({view:'my_day'})).tasks.length,0);
 await travel.saveSettings({currency:'USD',default_rate:.5,expected_version:0,operation_id:'settings-0001'},actor);
 const journey=await travel.save('travel',{...trip,operation_id:'before-backup-trip'},actor);
 await travel.save('cpd',{...learning,operation_id:'before-backup-cpd'},actor);
 const backup=await s.tools.backup();
 assert.equal(backup.version,6);
 await write('set_focus',{task_id:task.id,selected:true});
 assert.equal((await s.findTasks({view:'my_day'})).tasks.length,1);
 await travel.save('travel',{...trip,id:journey.id,expected_version:1,miles:93,operation_id:'after-backup-trip'},actor);
 await write('restore_backup',{backup,expected_cursor:await s.tools.revision()});
 assert.equal((await travel.list('travel'))[0].miles,12.5);
 assert.equal((await travel.settings()).currency,'USD');
 assert.equal((await travel.learning()).items.length,1);
 assert.equal((await s.findTasks({view:'my_day'})).tasks.length,0);
 day='2026-12-05';assert.deepEqual(await s.focusExclusions(),[]);
 await write('update_task',{task_id:task.id,expected_version:(await s.getTask(task.id)).version,changes:{due_date:day}});
 assert.equal((await s.findTasks({view:'my_day'})).tasks.length,1);
});

test('reset rejects stale, unapproved and other connector requests and preserves another owner and sign-in',async t=>{
 const db=fixture(t),reset=workspaceReset(db,owner),other=travelLearning(db,'another-owner');
 const travel=travelLearning(db,owner),s=workspace(db,owner);
 assert.equal((await reset.preview('alpha','empty-reset')).counts.travel_entries,0);
 await travel.save('travel',{...trip,operation_id:'trip-reset-1'},actor);
 await other.save('travel',{...trip,operation_id:'trip-other-1'},actor);
 const {record:book}=await s.write('save_note_folder',{title:'Synthetic book',kind:'notebook'},crypto.randomUUID(),actor);
 const {record:page}=await s.write('save_note',{title:'Synthetic page',notebook_id:book.id},crypto.randomUUID(),actor);
 await s.write('save_note_image',{page_id:page.id,mime:'image/png',data:'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jfN8AAAAASUVORK5CYII='},crypto.randomUUID(),actor);
 await db.prepare('INSERT INTO browser_sessions(token_hash,owner_id,expires_at) VALUES(?,?,?)').bind('test-session',owner,9999999999).run();
 const counts=(await reset.preview('alpha','first-reset')).counts;
 assert.equal(counts.note_images,1);assert.equal(counts.travel_entries,1);
 await assert.rejects(()=>reset.wipe('alpha','first-reset'),/Approval/);
 await assert.rejects(()=>reset.approve('first-reset','anything'),/Type RESET/);
 await reset.approve('first-reset','RESET WORKSPACE');
 await assert.rejects(()=>reset.wipe('beta','first-reset'),/preview/);
 await travel.save('cpd',{...learning,operation_id:'after-approval'},actor);
 await assert.rejects(()=>reset.wipe('alpha','first-reset'),/Conflict/);
 assert.equal((await travel.list('travel')).length,1);
 await reset.preview('alpha','second-reset');
 await reset.approve('second-reset','RESET WORKSPACE');
 const results=await Promise.all([reset.wipe('alpha','second-reset'),reset.wipe('alpha','second-reset')]);
 assert.equal(results.filter(row=>row.replayed).length,1);
 const final=(await reset.preview('alpha','final-reset')).counts;
 for(const [table,count] of Object.entries(final))assert.equal(count,table==='audit_events'?1:0,table);
 assert.equal((await other.list('travel')).length,1);
 assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM browser_sessions').first()).n,1);
 assert.deepEqual((await db.prepare('PRAGMA foreign_key_check').all()).results,[]);
});

test('content deletion protects linked projects, archives tasks and removes checklist steps atomically',async t=>{
 const db=fixture(t),s=workspace(db,owner);
 const write=(kind,input)=>s.write(kind,input,crypto.randomUUID(),actor);
 const project=(await write('create_project',{name:'Fictional project'})).record;
 const task=(await write('create_task',{changes:{title:'Fictional task',project_id:project.id}})).record;
 const detail=(await write('save_document',{id:task.id,kind:'task',expected_version:0,body:{checklist:[{id:'one',text:'First step'},{id:'two',text:'Second step'}]}})).record;
 const remove=(kind,id,expected_version,child_id)=>deleteContent(db,owner,actor,{kind,id,expected_version,child_id,operation_id:crypto.randomUUID()});
 await assert.rejects(()=>remove('project',project.id,1),/Conflict/);
 await assert.rejects(()=>remove('milestone',task.id,1),/Conflict/);
 await remove('checklist',task.id,detail.version,'one');
 assert.deepEqual((await s.tools.document(task.id)).body.checklist.map(row=>row.id),['two']);
 assert.equal((await remove('task',task.id,1)).recoverable,true);
 assert.equal((await s.getTask(task.id)).archived,true);
});

test('custom colour validation accepts hex and preserves named presets',()=>{
 const sample=colour=>({type:'doc',content:[{type:'paragraph',content:[{type:'text',text:'Synthetic text',marks:[
  {type:'highlight',attrs:{colour}},{type:'textColour',attrs:{colour:'#a043af'}}
 ]}]}]});
 assert.equal(noteDocument(sample('#22aaff')).doc.content[0].content[0].marks[0].attrs.colour,'#22aaff');
 assert.doesNotThrow(()=>noteDocument(sample('purple')));
 assert.throws(()=>noteDocument(sample('#aaaaaa;}')),/Unsupported note colour/);
 assert.equal(customNoteColourRule('highlight','#aaaaaa;}'),'');
});

test('local stdio shares its configured owner and database with the browser service',async()=>{
 const folder=mkdtempSync(path.join(tmpdir(),'neutral-connector-test-'));
 const file=path.join(folder,'workspace.sqlite3');
 const db=sqliteAdapter(file);
 db.exec(schema);
 try{
  await travelLearning(db,owner).save('travel',{...trip,operation_id:'local-connector-fixture'},actor);
  for(const write of [false,true]){
   const client=new Client({name:'Synthetic stdio test',version:'1.0.0'});
   const transport=new StdioClientTransport({command:process.execPath,args:[fileURLToPath(new URL('../local-connector.mjs',import.meta.url))],stderr:'pipe',
    env:{WORKSPACE_INSTALL:folder,WORKSPACE_OWNER:owner,WORKSPACE_CONNECTOR_WRITE:write?'1':'0',WORKSPACE_CONNECTOR_DELETE:'0',WORKSPACE_CONNECTOR_KNOWLEDGE_APPROVE:'0'}});
   transport.stderr.resume();
   await client.connect(transport);
   try{
    const {tools}=await client.listTools();
    assert.equal(tools.some(tool=>tool.name==='save_cpd'),write);
    assert.equal(tools.some(tool=>tool.name==='delete_content'),false);
    const result=await client.callTool({name:'list_travel',arguments:{}});
    assert.equal(JSON.parse(result.content[0].text).items[0].destination,trip.destination);
   }finally{await client.close();}
  }
 }finally{db.close();}
});

test('knowledge approval checks the proposal base version and forbids approving one’s own proposal',async t=>{
 const library=knowledge(fixture(t),owner);
 const draft=await library.propose({operation_id:crypto.randomUUID(),reason:'Example reason',
  article:{title:'Example reference',category:'Planning',summary:'A sample summary.',content:'A sample reference.'}},{actor,bot:true});
 await assert.rejects(()=>library.decide({id:draft.id,decision:'approve'},{actor,expected_version:0,client_id:'alpha'}),/own proposal/);
 await assert.rejects(()=>library.decide({id:draft.id,decision:'approve'},{actor:'connector:beta',expected_version:1,client_id:'beta'}),/Conflict/);
 const result=await library.decide({id:draft.id,decision:'approve'},{actor:'connector:beta',expected_version:0,client_id:'beta'});
 assert.equal(result.decided_by,'connector:beta');
 assert.equal(result.version,1);
});

test('a reset aborts if a concurrent change removes its request after the initial read',async t=>{
 const db=fixture(t),travel=travelLearning(db,owner),reset=workspaceReset(db,owner);
 await travel.save('travel',{...trip,operation_id:'race-test-trip'},actor);
 const operation='race-test-reset';
 await reset.preview('alpha',operation);
 await reset.approve(operation,'RESET WORKSPACE');
 const concurrent={
  prepare:db.prepare,
  async batch(statements){
   await db.prepare('DELETE FROM workspace_reset_requests WHERE owner_id=? AND operation_id=?').bind(owner,operation).run();
   return db.batch(statements);
  }
 };
 await assert.rejects(()=>workspaceReset(concurrent,owner).wipe('alpha',operation),/Conflict/);
 assert.equal((await travel.list('travel')).length,1);
});
