import {Plugin,NodeSelection} from '@tiptap/pm/state';
import {meetingFoldRanges,reconcileMeetingFolds} from './meeting-folds.mjs';
import {Decoration,DecorationSet} from '@tiptap/pm/view';
import {DOMSerializer} from '@tiptap/pm/model';
import {Extension} from '@tiptap/core';
import {Editor,Node,mergeAttributes} from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import {TableKit} from '@tiptap/extension-table';
import TaskList from '@tiptap/extension-task-list';
import TaskItem from '@tiptap/extension-task-item';
import {Mark} from '@tiptap/core';
import {noteDocument,NOTE_COLOURS,NOTE_COLOUR_CSS,customNoteColour,customNoteColourRule} from './notes-model.mjs';

function colourMark(name, tag, attribute) {
 const colours = NOTE_COLOURS[name];
 return Mark.create({
  name,
  addAttributes() {
   return {colour:{default:null,rendered:false}};
  },
  parseHTML() {
   return [{tag:`${tag}[${attribute}]`,getAttrs(element) {
    const colour=element.getAttribute(attribute);
    return (Object.hasOwn(colours,colour)||customNoteColour(colour))?{colour}:false;
   }}];
  },
  renderHTML({mark}) {
   registerColour(name,mark.attrs.colour);
   return [tag,{[attribute]:mark.attrs.colour},0];
  }
 });
}
const Highlight=colourMark('highlight','mark','data-note-highlight');
const TextColour=colourMark('textColour','span','data-note-text-colour');
let colourSheet;
const colourRules=new Set();
function registerColour(type,colour){
 const rule=customNoteColourRule(type,colour);
 if(!rule||colourRules.has(rule))return;
 if(!colourSheet){
  colourSheet=new CSSStyleSheet();
  document.adoptedStyleSheets=[...document.adoptedStyleSheets,colourSheet];
 }
 colourSheet.insertRule(rule);
 colourRules.add(rule);
}
function colourCSSFor(doc){
 const rules=new Set();
 function visit(n){
  for(const mark of n.marks||[]){
   const rule=customNoteColourRule(mark.type,mark.attrs?.colour);
   if(rule)rules.add(rule);
  }
  for(const child of n.content||[])visit(child);
 }
 visit(doc);
 return [NOTE_COLOUR_CSS,...rules].join('\n');
}
const typingColourKey='workspace.note-typing-colours';
function isNoteColour(type,colour){
 return Object.hasOwn(NOTE_COLOURS,type)&&
  (colour===null||Object.hasOwn(NOTE_COLOURS[type],colour)||customNoteColour(colour));
}
function typingColours(){
 try{
  const values=JSON.parse(localStorage.getItem(typingColourKey));
  return Object.fromEntries(Object.entries(values||{}).filter(([type,colour])=>isNoteColour(type,colour)));
 }catch{return {};}
}
const StickyColours=Extension.create({
 name:'stickyColours',
 addStorage(){return {choices:typingColours()};},
 addProseMirrorPlugins(){
  const choices=this.storage.choices;
  return [new Plugin({appendTransaction(_transactions,_old,state){
   const cursor=state.selection.$cursor;
   if(!cursor||!Object.keys(choices).length)return null;
   const existing=state.storedMarks||cursor.marks();
   let next=existing;
   for(const [name,colour] of Object.entries(choices)){
    const type=state.schema.marks[name];
    next=type.removeFromSet(next);
    if(colour&&cursor.parent.type.allowsMarkType(type))next=type.create({colour}).addToSet(next);
   }
   if(existing.length===next.length&&existing.every((mark,i)=>mark.eq(next[i])))return null;
   return state.tr.setStoredMarks(next);
  }})];
 }
});
function applyColour(editor,type,colour){
 if(!isNoteColour(type,colour))return;
 const choices=editor.storage.stickyColours.choices;
 choices[type]=colour;
 try{localStorage.setItem(typingColourKey,JSON.stringify(choices));}catch{}
 if(colour)editor.commands.setMark(type,{colour});
 else editor.commands.unsetMark(type);
 editor.view.focus();
}
// Folding is view state only: no content/schema changes or saved hidden flags.
const MeetingFolds=Extension.create({name:'meetingFolds',addStorage(){return {ids:new Set()};},addProseMirrorPlugins(){const ed=this.editor;return [new Plugin({props:{decorations(state){const decorations=[];let folded=false;state.doc.forEach((node,pos,index)=>{if(node.type.name==='meetingMeta'){const id=node.attrs.meeting_id||(!index?window.WorkspaceNotes?.current()?.id:null);folded=ed.storage.meetingFolds.ids.has(id);}else if(folded)decorations.push(Decoration.node(pos,pos+node.nodeSize,{class:'meeting-folded-content'}));});return DecorationSet.create(state.doc,decorations);}},appendTransaction(transactions,oldState,newState){const ids=ed.storage.meetingFolds.ids;if(!ids.size){if(transactions.some(t=>t.docChanged))queueMicrotask(()=>syncMeetingFolds(ed));return null;}const next=reconcileMeetingFolds(ids,oldState,newState,transactions,window.WorkspaceNotes?.current()?.id);if(next.size===ids.size&&[...ids].every(id=>next.has(id)))return null;ed.storage.meetingFolds.ids=next;queueMicrotask(()=>syncMeetingFolds(ed));return newState.tr.setMeta('meeting-folds',true);}})];}});
function foldAllMeetings(ed,collapsed){const ranges=meetingFoldRanges(ed.state.doc,window.WorkspaceNotes?.current()?.id);ed.storage.meetingFolds.ids=collapsed?new Set(ranges.map(r=>r.id).filter(Boolean)):new Set();let tr=ed.state.tr;if(collapsed&&ranges.length)tr=tr.setSelection(NodeSelection.create(ed.state.doc,ranges[0].from));ed.view.dispatch(tr.setMeta('meeting-folds',true));syncMeetingFolds(ed);}
function syncMeetingFolds(ed){if(ed.isDestroyed)return;ed.view.dom.querySelectorAll('[data-meeting-toggle]').forEach(b=>{const id=b.dataset.meetingToggle||window.WorkspaceNotes?.current()?.id,collapsed=ed.storage.meetingFolds.ids.has(id);b.textContent=collapsed?'▸':'▾';b.setAttribute('aria-expanded',String(!collapsed));b.setAttribute('aria-label',(collapsed?'Expand':'Collapse')+' meeting '+b.dataset.topic);});const ranges=meetingFoldRanges(ed.state.doc,window.WorkspaceNotes?.current()?.id);const controls=document.querySelector('[data-meeting-fold-controls]');if(controls)controls.hidden=!ranges.length;document.querySelectorAll('[data-meeting-fold-all]').forEach(b=>b.disabled=b.dataset.meetingFoldAll==='collapse'?ranges.every(r=>ed.storage.meetingFolds.ids.has(r.id)):!ed.storage.meetingFolds.ids.size);}
const TaskReference=Node.create({name:'systemTask',group:'block',atom:true,addAttributes(){return {task_id:{default:''},label:{default:'Task'}};},parseHTML(){return [{tag:'div[data-system-task]'}];},renderHTML({node}){return ['div',{'data-system-task':node.attrs.task_id},'[Task] '+node.attrs.label];},renderText({node}){return '[Task] '+node.attrs.label;},addNodeView(){return ({node,editor})=>{const dom=document.createElement('div');dom.className='system-task-reference';dom.dataset.systemTask=node.attrs.task_id;dom.dataset.readonly=String(!editor.isEditable);dom.contentEditable='false';const check=document.createElement('input');check.type='checkbox';check.disabled=true;check.setAttribute('aria-label','Complete linked task');const label=document.createElement('button');label.type='button';label.textContent=node.attrs.label;dom.append(check,label);check.addEventListener('click',event=>{event.preventDefault();event.stopPropagation();document.dispatchEvent(new CustomEvent('note-task-toggle',{detail:{id:node.attrs.task_id,checked:dom.dataset.done!=='true',dom}}));});label.addEventListener('click',()=>document.dispatchEvent(new CustomEvent('note-task-open',{detail:{id:node.attrs.task_id}})));queueMicrotask(()=>document.dispatchEvent(new CustomEvent('note-task-refresh',{detail:{dom,id:node.attrs.task_id}})));return {dom,stopEvent:()=>true,ignoreMutation:()=>true};};}});
const ProjectReference=Node.create({name:'projectRef',group:'inline',inline:true,atom:true,addAttributes(){return {project_id:{default:''},label:{default:'Project'}};},parseHTML(){return [{tag:'span[data-project-ref]'}];},renderHTML({node}){return ['span',{'data-project-ref':node.attrs.project_id,class:'project-reference'},'@'+node.attrs.label];},renderText({node}){return '@'+node.attrs.label;},addNodeView(){return ({node})=>{const dom=document.createElement('button');dom.type='button';dom.className='project-reference';dom.textContent='@'+node.attrs.label;queueMicrotask(()=>document.dispatchEvent(new CustomEvent('note-project-refresh',{detail:{dom,id:node.attrs.project_id}})));dom.contentEditable='false';dom.addEventListener('click',()=>document.dispatchEvent(new CustomEvent('note-project-open',{detail:{id:node.attrs.project_id}})));return {dom,stopEvent:()=>true,ignoreMutation:()=>true};};}});
import {ukMeetingTime} from './meeting-time.mjs';
window.ukMeetingTime=ukMeetingTime;
const MeetingMeta=Node.create({name:'meetingMeta',group:'block',atom:true,addAttributes(){return {meeting_id:{default:null},topic:{default:''},when:{default:''},timezone:{default:null},participants:{default:''},project_id:{default:null},workstream_id:{default:null}};},renderHTML({node}){return ['div',{'data-meeting-id':node.attrs.meeting_id||'',class:'meeting-metadata'},ukMeetingTime(node.attrs.when,node.attrs.timezone).replace('T',' ')+' — '+node.attrs.topic+' · Participants: '+(node.attrs.participants||'Not added')+' · '+'UK time (GMT/BST)'];},renderText({node}){return ukMeetingTime(node.attrs.when,node.attrs.timezone).replace('T',' ')+' — '+node.attrs.topic+' · Participants: '+node.attrs.participants;},addNodeView(){return ({node,editor,getPos})=>{const dom=document.createElement('div');dom.className='meeting-metadata';dom.dataset.meetingId=node.attrs.meeting_id||'';dom.contentEditable='false';const title=document.createElement('strong');title.textContent=ukMeetingTime(node.attrs.when,node.attrs.timezone).replace('T',' ')+' — '+node.attrs.topic;const details=document.createElement('div');details.textContent='Participants: '+(node.attrs.participants||'Not added')+' · '+'UK time (GMT/BST)';const links=document.createElement('small');queueMicrotask(()=>document.dispatchEvent(new CustomEvent('note-meeting-label',{detail:{dom:links,metadata:node.attrs}})));const edit=document.createElement('button');edit.type='button';edit.textContent='⋯';edit.className='meeting-options-trigger';edit.setAttribute('aria-label','Options for meeting '+node.attrs.topic);edit.title='Meeting options';edit.setAttribute('aria-haspopup','dialog');edit.disabled=false;edit.onclick=()=>document.dispatchEvent(new CustomEvent('note-meeting-options',{detail:{id:node.attrs.meeting_id}}));const fold=document.createElement('button');fold.type='button';fold.className='meeting-fold-trigger';fold.dataset.meetingToggle=node.attrs.meeting_id||'';fold.dataset.topic=node.attrs.topic;fold.textContent='▾';fold.setAttribute('aria-expanded','true');fold.setAttribute('aria-label','Collapse meeting '+node.attrs.topic);fold.onmousedown=e=>e.preventDefault();fold.onclick=()=>{const id=node.attrs.meeting_id||window.WorkspaceNotes?.current()?.id;if(editor.storage.meetingFolds.ids.has(id))editor.storage.meetingFolds.ids.delete(id);else editor.storage.meetingFolds.ids.add(id);editor.view.dispatch(editor.state.tr.setSelection(NodeSelection.create(editor.state.doc,getPos())).setMeta('meeting-folds',true));syncMeetingFolds(editor);};dom.append(fold,title,details,links,edit);queueMicrotask(()=>syncMeetingFolds(editor));return {dom,stopEvent:()=>true,ignoreMutation:()=>true};};}});
const Screenshot=Node.create({name:'screenshot',group:'block',atom:true,addAttributes(){return {image_id:{default:''},alt:{default:'Screenshot'}};},renderHTML({node}){return ['figure',{'data-screenshot':node.attrs.image_id},['figcaption',{},node.attrs.alt]];},renderText({node}){return '[Screenshot] '+node.attrs.alt;},addNodeView(){return ({node})=>{const dom=document.createElement('figure');dom.className='note-screenshot';dom.dataset.screenshot=node.attrs.image_id;dom.contentEditable='false';const img=document.createElement('img');img.alt=node.attrs.alt;img.loading='lazy';dom.append(img);queueMicrotask(()=>document.dispatchEvent(new CustomEvent('note-screenshot-load',{detail:{dom:img,id:node.attrs.image_id}})));return {dom,stopEvent:()=>false,ignoreMutation:()=>true,destroy:()=>document.dispatchEvent(new CustomEvent('note-screenshot-unload',{detail:{dom:img}}))};};}});
window.NoteEditor={validate:noteDocument,colours:NOTE_COLOURS,colourCSS:NOTE_COLOUR_CSS,colourCSSFor,applyColour,foldAll:foldAllMeetings,html(ed,doc){const inert=document.implementation.createHTMLDocument(''),container=inert.createElement('div');const serializer=DOMSerializer.fromSchema(ed.schema),clean=spec=>Array.isArray(spec)?spec.map((value,index)=>{if(index===1&&value&&typeof value==='object'&&!Array.isArray(value)){const {style,...attrs}=value;if(typeof style==='string'){const align=style.match(/text-align:\s*(left|center|right|justify)/);if(align)attrs.align=align[1];}return attrs;}return clean(value);}):spec,wrap=functions=>Object.fromEntries(Object.entries(functions).map(([name,fn])=>[name,(...args)=>clean(fn(...args))]));container.append(new DOMSerializer(wrap(serializer.nodes),wrap(serializer.marks)).serializeFragment(ed.schema.nodeFromJSON(doc).content,{document:inert}));return container.innerHTML;},create(element,doc,editable,onUpdate){return new Editor({element,injectCSS:false,extensions:[Highlight,TextColour,StickyColours,MeetingFolds,Screenshot,TaskReference,ProjectReference,MeetingMeta,StarterKit.configure({trailingNode:false,heading:{levels:[1,2,3]},link:{openOnClick:false,autolink:false,protocols:['http','https']}}),TableKit.configure({table:{resizable:false}}),TaskList,TaskItem.configure({nested:true})],content:doc,editable,enableContentCheck:true,onCreate:({editor})=>editor.view.dispatch(editor.state.tr),editorProps:{handleKeyDown:(view,event)=>{const menu=document.getElementById('noteCommandMenu');if(!menu)return false;const buttons=[...menu.querySelectorAll('button')];if(event.key==='Escape'){menu.remove();event.preventDefault();return true;}if(['ArrowDown','ArrowUp'].includes(event.key)){let i=Number(menu.dataset.index||0);i=(i+(event.key==='ArrowDown'?1:buttons.length-1))%buttons.length;menu.dataset.index=String(i);buttons.forEach((b,n)=>b.setAttribute('aria-selected',String(n===i)));event.preventDefault();return true;}if(event.key==='Enter'&&buttons.length){buttons[Number(menu.dataset.index||0)].click();event.preventDefault();return true;}return false;},attributes:{role:'textbox','aria-label':'Note content','aria-multiline':'true'},handlePaste:(view,event)=>{if(event.clipboardData?.files.length){event.preventDefault();document.dispatchEvent(new CustomEvent('note-screenshot-paste',{detail:{files:[...event.clipboardData.files]}}));return true;}return false;},handleDrop:(view,event)=>{if(event.dataTransfer?.files.length){event.preventDefault();document.dispatchEvent(new CustomEvent('note-screenshot-paste',{detail:{files:[...event.dataTransfer.files]}}));return true;}return false;}},onUpdate:({editor})=>{const pos=editor.state.selection.from,part=editor.state.selection.$from.parent.textBetween(0,editor.state.selection.$from.parentOffset,'');const match=part.match(/(?:^|\s)[@#]([\w ]{0,50})$/);document.dispatchEvent(new CustomEvent('note-command-query',{detail:match?{query:match[1],from:pos-match[1].length-1,to:pos,editor}:null}));try{noteDocument(editor.getJSON());onUpdate();}catch(e){onUpdate(e);}}});}};
