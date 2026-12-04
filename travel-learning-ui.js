'use strict';
let travelViewGeneration=0;
function renderTravelLearning(){
 const kind=state.view,isTravel=kind==='travel',generation=++travelViewGeneration;
 $('workspaceTitle').textContent=$('viewTitle').textContent=isTravel?'Travel & Mileage':'Learning & CPD';
 $('viewDescription').textContent=isTravel?'Manage journeys and mileage claims':'Track learning activities and IDP site visits';
 for(const id of ['planFilterWrap','completionFilterWrap','exportPanel','newTask','projectFilterWrap','dayProjectWrap','newProjectTop'])$(id).hidden=true;
 document.querySelector('.filters .search').hidden=true;
 document.querySelectorAll('[data-view]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.view===kind)));
 $('content').textContent='Loading…';
 Promise.all([api('/api/'+kind),isTravel?api('/api/mileage-settings'):null]).then(([data,settings])=>{
  if(generation!==travelViewGeneration||state.view!==kind)return;
  mountTravelLearning(kind,isTravel?data:data.items,settings,data.site_visits||[]);
 }).catch(error=>{if(generation===travelViewGeneration&&state.view===kind)$('content').textContent=error.message;});
 return true;
}
function mountTravelLearning(kind,items,settings,visits){
 const isTravel=kind==='travel',currency=settings?.currency;
 const fields=isTravel?[
  ['origin','Origin','text','required maxlength="1000"'],['destination','Destination','text','required maxlength="1000"'],
  ['purpose','Business purpose','text','maxlength="1000"'],['miles','Miles','number','required min="0" max="1000000" step="any"'],
  ['rate','Rate per mile ('+currency+')','number','min="0" max="1000000" step="any"'],
  ['claimed','Claimed','checkbox'],['idp_linked','IDP site visit','checkbox']
 ]:[
  ['title','Activity','text','required maxlength="1000"'],['category','Category','text','maxlength="100"'],
  ['hours','CPD hours','number','required min="0" max="1000000" step="any"'],['notes','Notes','text','maxlength="8000"']
 ];
 const states=['Booked','Completed','Cancelled'];
 const options=states.map(value=>'<option>'+value+'</option>').join('');
 const columns=[['date','Date'],...fields.map(([name,title])=>[name,title]),['status','Status']];
 const summary=node('p'),filters='<label>From date<input id="journeyFrom" type="date"></label><label>To date<input id="journeyTo" type="date"></label><label>Status<select id="journeyStatus"><option value="">All statuses</option>'+options+'</select></label>';
 const controls=isTravel?(state.canWrite?'<details><summary>Mileage settings</summary><form id="mileageSettings" class="travel-learning-form"><label>Currency<input name="currency" required maxlength="3" pattern="[A-Z]{3}" value="'+esc(currency)+'"></label><label>Default rate per mile<input name="default_rate" type="number" min="0" max="1000000" step="any" value="'+esc(settings.default_rate)+'"></label><button>Save settings</button></form><p class="sub">The default applies to new journeys. Use one currency per workspace.</p></details>':'')+'<button type="button" id="mileageDownload">Export selected journeys (.xlsx)</button>':'';
 const formFields=fields.map(([name,label,type,attrs=''])=>'<label>'+esc(label)+'<input name="'+name+'" type="'+type+'" '+attrs+'></label>').join('');
 const form=state.canWrite?'<form id="travelLearningForm" class="travel-learning-form"><label>Date<input name="date" type="date" required></label>'+formFields+'<label>Status<select name="status">'+options+'</select></label><button type="submit">Save record</button><button type="button" id="newTravelEntry">New record</button></form>':'';
 $('content').innerHTML='<section class="graph-panel" id="travelControls">'+form+controls+'<div class="travel-learning-form">'+filters+'</div></section><div class="travel-learning-table" id="travelTable"></div>';
 $('travelControls').prepend(summary);
 const formNode=$('travelLearningForm');
 let editing=null;
 const expense=row=>row.rate===null?null:Math.round((row.miles*row.rate+Number.EPSILON)*100)/100;
 const selection=new Set(items.filter(row=>row.status==='Completed'&&!row.claimed).map(row=>row.id));
 function resetForm(){
  if(!formNode)return;
  editing=null;
  formNode.reset();
  formNode.elements.date.value=today();
  formNode.elements.status.value='Completed';
  if(isTravel)formNode.elements.rate.value=settings.default_rate??'';
 }
 resetForm();
 function filtered(){
  return items.filter(row=>(!$('journeyFrom').value||row.date>=$('journeyFrom').value)&&(!$('journeyTo').value||row.date<=$('journeyTo').value)&&(!$('journeyStatus').value||row.status===$('journeyStatus').value));
 }
 function draw(){
  const visible=filtered(),completed=visible.filter(row=>row.status==='Completed');
  const total=completed.reduce((sum,row)=>sum+(isTravel?row.miles:row.hours),0);
  const unclaimed=completed.filter(row=>!row.claimed);
  const amount=unclaimed.reduce((sum,row)=>sum+(expense(row)||0),0);
  const booked=visible.filter(row=>row.status==='Booked').length;
  summary.textContent=completed.length+' completed · '+booked+' booked · '+total.toLocaleString()+(isTravel?' miles · '+unclaimed.reduce((sum,row)=>sum+row.miles,0).toLocaleString()+' unclaimed miles · '+currency+' '+amount.toFixed(2)+' estimated on journeys with rates':' CPD hours');
  const heading=(isTravel?'<th>Export</th>':'')+columns.map(([,title])=>'<th scope="col">'+esc(title)+'</th>').join('')+(state.canWrite?'<th scope="col">Actions</th>':'');
  const rows=visible.map(row=>{
   const position=items.indexOf(row);
   const cells=columns.map(([name])=>'<td>'+esc(['claimed','idp_linked'].includes(name)?row[name]?'Yes':'No':row[name])+'</td>').join('');
   return '<tr>'+(isTravel?'<td><input type="checkbox" aria-label="Select journey '+esc(row.origin+' to '+row.destination)+'" data-mileage-row="'+position+'" '+(selection.has(row.id)?'checked':'')+'></td>':'')+cells+
    (state.canWrite?'<td><button data-travel-edit="'+position+'">Edit</button> <button data-travel-remove="'+position+'">Delete</button></td>':'')+'</tr>';
  }).join('');
  const categories=!isTravel?[...new Set(completed.map(row=>row.category||'Other'))].sort().map(category=>'<li>'+esc(category)+' · '+completed.filter(row=>(row.category||'Other')===category).reduce((sum,row)=>sum+row.hours,0).toLocaleString()+' hours</li>').join(''):'';
  $('travelTable').innerHTML=(rows?'<table><thead><tr>'+heading+'</tr></thead><tbody>'+rows+'</tbody></table>':'<p>No records match these filters.</p>')+
   (!isTravel?(categories?'<h3>Completed hours by category</h3><ul>'+categories+'</ul>':'')+'<h3>IDP site visits from Travel</h3>'+
    (visits.filter(row=>(!$('journeyFrom').value||row.date>=$('journeyFrom').value)&&(!$('journeyTo').value||row.date<=$('journeyTo').value)&&(!$('journeyStatus').value||row.status===$('journeyStatus').value)).map(row=>'<p>'+esc(row.date+' · '+row.destination+' · '+row.status)+'</p>').join('')||'<p>No linked journeys for these filters.</p>'):'');
 }
 for(const id of ['journeyFrom','journeyTo','journeyStatus'])$(id).onchange=draw;
 function refresh(){if(state.view===kind)renderTravelLearning();}
 if(formNode){
  $('newTravelEntry').onclick=resetForm;
  formNode.onsubmit=async event=>{
   event.preventDefault();
   const data=Object.fromEntries(new FormData(formNode));
   const button=formNode.querySelector('[type=submit]');
   button.disabled=true;
   try{
    if(isTravel){
     data.miles=Number(data.miles);data.rate=data.rate===''?null:Number(data.rate);
     data.claimed=formNode.elements.claimed.checked;data.idp_linked=formNode.elements.idp_linked.checked;
    }else data.hours=Number(data.hours);
    await api('/api/'+kind,{...data,id:editing?.id,expected_version:editing?.version??0,operation_id:crypto.randomUUID()});
    refresh();
   }catch(error){announce(error.message);button.disabled=false;}
  };
 }
 $('travelTable').onchange=event=>{
  if(!event.target.hasAttribute('data-mileage-row'))return;
  const id=items[Number(event.target.dataset.mileageRow)].id;
  if(event.target.checked)selection.add(id);else selection.delete(id);
 };
 $('travelTable').onclick=async event=>{
  const button=event.target.closest('button');
  if(!button)return;
  if(button.hasAttribute('data-travel-edit')){
   editing=items[Number(button.dataset.travelEdit)];
   for(const [name,value] of Object.entries(editing)){
    const input=formNode.elements.namedItem(name);
    if(input?.type==='checkbox')input.checked=Boolean(value);
    else if(input)input.value=value??'';
   }
   formNode.elements.date.focus();
  }else if(button.hasAttribute('data-travel-remove')&&confirm('Permanently delete this record?')){
   const row=items[Number(button.dataset.travelRemove)];
   button.disabled=true;
   try{
    await api('/api/'+kind,{id:row.id,expected_version:row.version,operation_id:crypto.randomUUID(),remove:true});
    refresh();
   }catch(error){announce(error.message);button.disabled=false;}
  }
 };
 if($('mileageSettings'))$('mileageSettings').onsubmit=async event=>{
  event.preventDefault();
  const {currency,default_rate}=Object.fromEntries(new FormData(event.target));
  try{
   await api('/api/mileage-settings',{currency,default_rate:default_rate===''?null:Number(default_rate),expected_version:settings.version,operation_id:crypto.randomUUID()});
   refresh();
  }catch(error){announce(error.message);}
 };
 if(isTravel)$('mileageDownload').onclick=()=>{
  const selected=filtered().filter(row=>selection.has(row.id));
  if(!selected.length){announce('Select at least one journey in the current date range.');return;}
  downloadPrivate(mileageWorkbook(selected,currency),'mileage.xlsx','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
 };
 draw();
}
function mileageWorkbook(items,currency){
 const columns=['Journey date','Origin','Destination','Business purpose','Miles','Rate ('+currency+'/mile)','Reimbursement ('+currency+')','Claim status'];
 const cell=(r,c,value,style=0,formula='')=>{
  const ref=String.fromCharCode(65+c)+r,base='<c r="'+ref+'" s="'+style+'"';
  if(formula)return base+'><f>'+workbookXML(formula)+'</f>'+(value==null?'':'<v>'+value+'</v>')+'</c>';
  if(typeof value==='number')return base+'><v>'+value+'</v></c>';
  if(value==null)return base+'/>';
  return base+' t="inlineStr"><is><t xml:space="preserve">'+workbookXML(value)+'</t></is></c>';
 };
 const row=(r,values)=>'<row r="'+r+'">'+values.map((value,index)=>cell(r,index,...value)).join('')+'</row>';
 let miles=0,amount=0;
 const body=row(1,columns.map(value=>[value,1]))+items.map((item,i)=>{
  const r=i+2,serial=(Date.parse(item.date)-Date.UTC(1899,11,30))/86400000;
  const value=item.rate==null?null:Math.round((item.miles*item.rate+Number.EPSILON)*100)/100;
  miles+=item.miles;amount+=value??0;
  return row(r,[[serial<61?serial-1:serial,2],[item.origin],[item.destination],[item.purpose],[item.miles,3],[item.rate,5],[value,4,'IF(ISNUMBER(F'+r+'),ROUND(E'+r+'*F'+r+',2),"")'],[item.claimed?'Claimed':'Unclaimed']]);
 }).join('');
 const last=items.length+1;
 const totals=row(last+1,[[null],[null],[null],['Total',1],[miles,3,'SUM(E2:E'+last+')'],[null],[Math.round(amount*100)/100,4,'SUM(G2:G'+last+')']]);
 const ns='http://schemas.openxmlformats.org/spreadsheetml/2006/main',rel='http://schemas.openxmlformats.org/officeDocument/2006/relationships',pkg='http://schemas.openxmlformats.org/package/2006/relationships';
 const types='application/vnd.openxmlformats-officedocument.spreadsheetml.';
 const styles='<styleSheet xmlns="'+ns+'"><numFmts count="2"><numFmt numFmtId="164" formatCode="yyyy-mm-dd"/><numFmt numFmtId="165" formatCode="0.00####"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="6"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/><xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="4" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="4" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="165" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';
 return zipFiles({
  '[Content_Types].xml':'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="'+types+'sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="'+types+'worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="'+types+'styles+xml"/></Types>',
  '_rels/.rels':'<Relationships xmlns="'+pkg+'"><Relationship Id="rId1" Type="'+rel+'/officeDocument" Target="xl/workbook.xml"/></Relationships>',
  'xl/workbook.xml':'<workbook xmlns="'+ns+'" xmlns:r="'+rel+'"><sheets><sheet name="Mileage" sheetId="1" r:id="rId1"/></sheets><calcPr fullCalcOnLoad="1"/></workbook>',
  'xl/_rels/workbook.xml.rels':'<Relationships xmlns="'+pkg+'"><Relationship Id="rId1" Type="'+rel+'/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="'+rel+'/styles" Target="styles.xml"/></Relationships>',
  'xl/styles.xml':styles,
  'xl/worksheets/sheet1.xml':'<worksheet xmlns="'+ns+'"><cols>'+[15,24,24,44,12,18,23,16].map((width,i)=>'<col min="'+(i+1)+'" max="'+(i+1)+'" width="'+width+'" customWidth="1"/>').join('')+'</cols><sheetData>'+body+totals+'</sheetData><autoFilter ref="A1:H'+last+'"/></worksheet>'
 });
}
