import {workspaceMutation} from './workspace-mutation.mjs';

const records={
 task:['tasks',"item_type='Task' AND NOT EXISTS(SELECT 1 FROM todo_items WHERE owner_id=?1 AND task_id=?5 AND is_general=1)",true],
 milestone:['tasks',"item_type='Milestone'",true],
 todo:['tasks','EXISTS(SELECT 1 FROM todo_items WHERE owner_id=?1 AND task_id=?5 AND is_general=1)',true],
 note:['note_pages','1',true],
 notebook:['note_folders',"kind='notebook'",true],
 section:['note_folders',"kind='section'",true],
 person:['people','1',true],
 interaction:['people_interactions','1',true],
 risk:['risks','1',true],
 travel:['travel_entries','1',false],
 cpd:['cpd_entries','1',false],
 template:['workspace_documents',"kind='template'",true],
 project:['projects','1',false],
 knowledge_proposal:['knowledge_proposals',"status<>'approved'",false],
 attachment:['note_images','1',false],
 workstream:['workstreams','1',false],
 knowledge_article:['knowledge_current','1',false],
 checklist:['workspace_documents',"kind IN ('task','template')",false]
};
export const deletableKinds=Object.keys(records);

export function deleteContent(db,owner,actor,input){
 const {kind,id,expected_version,operation_id,child_id}=input;
 if(!Object.hasOwn(records,kind)||typeof id!=='string'||!id||id.length>100||
    !Number.isInteger(expected_version)||expected_version<1||
    (kind==='checklist'&&(typeof child_id!=='string'||!child_id||child_id.length>100)))throw Error('A record kind, ID and current version are required.');
 const [table,condition,recoverable]=records[kind];
 return workspaceMutation(db,owner,actor,'delete_content',{kind,id,expected_version,child_id},operation_id,async sql=>{
  const unversioned=['knowledge_proposal','attachment','workstream'].includes(kind);
  const idColumn=kind==='knowledge_article'?'article_id':'id';
  const ownership=kind==='workstream'?'project_id IN(SELECT id FROM projects WHERE owner_id=?1)':'owner_id=?1';
  const where=ownership+' AND '+idColumn+'=?5 AND '+condition;
  let guard='EXISTS(SELECT 1 FROM '+table+' WHERE '+where+' AND '+(unversioned?'1':'version')+'=?6)';
  const statements=[];
  const match=ownership+' AND '+idColumn+'=?2';
  const remove=()=>sql('DELETE FROM '+table+' WHERE '+match,owner,id);

  if(kind==='project'){
   guard+=" AND NOT EXISTS(SELECT 1 FROM people p,json_each(p.project_ids) j WHERE p.owner_id=?1 AND j.value=?5)";
   guard+=" AND NOT EXISTS(SELECT 1 FROM note_meetings WHERE owner_id=?1 AND (project_id=?5 OR EXISTS(SELECT 1 FROM json_each(project_refs) WHERE value=?5)))";
   guard+=" AND NOT EXISTS(SELECT 1 FROM note_pages,json_tree(doc_json) j WHERE owner_id=?1 AND (j.key='project_id' AND j.value=?5 OR j.key='projects' AND EXISTS(SELECT 1 FROM json_each(j.value) WHERE value=?5)))";
   statements.push(sql('DELETE FROM project_information WHERE owner_id=?1 AND id=?2',owner,id),remove());
  }else if(kind==='workstream'){
   guard+=' AND NOT EXISTS(SELECT 1 FROM note_meetings WHERE owner_id=?1 AND workstream_id=?5)';
   statements.push(remove());
  }else if(kind==='knowledge_article'){
   statements.push(sql('DELETE FROM knowledge_revisions WHERE owner_id=?1 AND article_id=?2',owner,id),
    sql('DELETE FROM knowledge_proposals WHERE owner_id=?1 AND article_id=?2',owner,id));
  }else if(kind==='attachment'){
   // A packed note may carry references spanning chunk boundaries. Refuse until they can be checked.
   guard+=" AND NOT EXISTS(SELECT 1 FROM note_pages,json_tree(doc_json) j WHERE owner_id=?1 AND ((j.key='image_id' AND j.value=?5) OR (j.key='storage' AND j.value='chunks-v1')))";
   guard+=" AND NOT EXISTS(SELECT 1 FROM note_revisions,json_tree(json_extract(snapshot,'$.doc_json')) j WHERE owner_id=?1 AND ((j.key='image_id' AND j.value=?5) OR (j.key='storage' AND j.value='chunks-v1')))";
   statements.push(remove());
  }else if(kind==='checklist'){
   guard+=" AND EXISTS(SELECT 1 FROM workspace_documents d,json_each(d.body,'$.checklist') j WHERE d.owner_id=?1 AND d.id=?5 AND json_extract(j.value,'$.id')=?7)";
   statements.push(sql("UPDATE workspace_documents SET body=json_set(body,'$.checklist',json((SELECT json_group_array(json(j.value)) FROM json_each(body,'$.checklist') j WHERE json_extract(j.value,'$.id')<>?3))),version=version+1 WHERE "+match,owner,id,child_id));
  }else if(kind==='template'){
   statements.push(sql("UPDATE workspace_documents SET body=json_set(body,'$.archived',json('true')),version=version+1 WHERE "+match,owner,id));
  }else if(recoverable){
   statements.push(sql('UPDATE '+table+' SET archived=1,version=version+1 WHERE '+match,owner,id));
  }else statements.push(remove());
  return {entity:kind,id,guard,params:[id,expected_version,...(kind==='checklist'?[child_id]:[])],statements,
   result:{id,kind,deleted:true,recoverable,...(child_id?{child_id}:{})}};
 });
}
