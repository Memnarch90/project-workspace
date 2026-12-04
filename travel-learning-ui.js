'use strict';
let travelViewGeneration=0;
function renderTravelLearning(){
 const kind=state.view==='travel'?'travel':'cpd',isTravel=kind==='travel',generation=++travelViewGeneration;
 $('workspaceTitle').textContent=$('viewTitle').textContent=isTravel?'Travel & Mileage':'Learning & CPD';
 $('viewDescription').textContent=isTravel?'Record journeys and export a plain mileage spreadsheet':'Record professional development and linked site visits';
 for(const id of ['planFilterWrap','completionFilterWrap','exportPanel','newTask','projectFilterWrap','dayProjectWrap','newProjectTop'])$(id).hidden=true;
 document.querySelector('.filters .search').hidden=true;
 document.querySelectorAll('[data-view]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.view===state.view)));
 $('content').textContent='Loading…';
 api('/api/'+kind).then(data=>{
 if(generation!==travelViewGeneration||state.view!==kind)return;
 const items=isTravel?data:data.items;
 const field=(name,label,type='text',extra='')=>'<label>'+label+'<input name="'+name+'" type="'+type+'" '+extra+'></label>';
 const form='<form id="travelLearningForm" class="travel-learning-form"><input type="hidden" name="id"><input type="hidden" name="version">'+field('date','Date','date','required')+(isTravel?field('origin','From','text','required')+field('destination','To','text','required')+field('purpose','Purpose')+field('miles','Miles (total)','number','min="0" step="0.01" required')+field('rate','Rate per mile (£), optional','number','min="0" step="0.001"')+'<label><input name="claimed" type="checkbox"> Claimed</label><label><input name="idp_linked" type="checkbox"> IDP site visit</label>':field('title','Learning activity','text','required')+field('category','Category')+field('hours','Hours','number','min="0" step="0.1" required')+field('notes','Notes'))+'<label>Status<select name="status"><option>Completed</option><option>Booked</option><option>Cancelled</option></select></label><button type="submit">Save record</button><button type="reset">New record</button></form>';
 const cols=isTravel?['Date','From','To','Purpose','Miles','Rate (£)','Status','Claimed','IDP']:['Date','Activity','Category','Hours','Status','Notes'];
 const keys=isTravel?['date','origin','destination','purpose','miles','rate','status','claimed','idp_linked']:['date','title','category','hours','status','notes'];
 const completed=items.filter(r=>r.status==='Completed');
 $('content').innerHTML='<section class="graph-panel"><p>'+completed.length+' completed · '+completed.reduce((n,r)=>n+Number(isTravel?r.miles:r.hours),0).toFixed(1)+(isTravel?' miles':' hours')+'</p>'+(state.canWrite?form:'')+(isTravel?'<p>Rates are user-entered; no employer or tax rules are assumed.</p><button id="mileageDownload">Export selected completed trips (.xlsx)</button>':'')+'</section><div class="travel-learning-table"><table><thead><tr>'+(isTravel?'<th>Export</th>':'')+cols.map(c=>'<th>'+esc(c)+'</th>').join('')+'<th></th></tr></thead><tbody>'+items.map((r,i)=>'<tr>'+(isTravel?'<td><input type="checkbox" data-mileage-row="'+i+'" '+(r.status==='Completed'&&!r.claimed?'checked':'')+(r.status!=='Completed'?' disabled':'')+' aria-label="Select trip"></td>':'')+keys.map(k=>'<td>'+esc(String(['claimed','idp_linked'].includes(k)?r[k]?'Yes':'No':r[k]??''))+'</td>').join('')+'<td>'+(state.canWrite?'<button data-travel-edit="'+i+'">Edit</button>':'')+'</td></tr>').join('')+'</tbody></table></div>'+(!isTravel?'<h3>IDP site visits from Travel</h3>'+data.site_visits.map(r=>'<p>'+esc(r.date+' · '+r.destination+' · '+r.purpose)+'</p>').join(''):'');
 const f=$('travelLearningForm');
 if(f){f.elements.date.value=today();f.onreset=()=>{f.elements.id.defaultValue='';f.elements.version.defaultValue='';};f.onsubmit=async e=>{e.preventDefault();const d=new FormData(f),a=Object.fromEntries(d);if(a.id){a.expected_version=Number(a.version);}else{delete a.id;}delete a.version;if(isTravel){a.miles=Number(a.miles);a.rate=a.rate===''?null:Number(a.rate);a.claimed=f.elements.claimed.checked;a.idp_linked=f.elements.idp_linked.checked;}else a.hours=Number(a.hours);try{await api('/api/'+kind,a);render();}catch(error){announce(error.message);}};
 $('content').querySelectorAll('[data-travel-edit]').forEach(b=>b.onclick=()=>{const r=items[Number(b.dataset.travelEdit)];for(const [k,v] of Object.entries(r)){const el=f.elements[k];if(el){if(el.type==='checkbox')el.checked=!!v;else el.value=v??'';}}f.elements.version.value=r.version;});}
 if(isTravel)$('mileageDownload').onclick=()=>{const selected=[...$('content').querySelectorAll('[data-mileage-row]:checked')].map(e=>items[Number(e.dataset.mileageRow)]);if(!selected.length){announce('Select at least one completed trip.');return;}const blob=mileageWorkbook(selected);const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download='mileage.xlsx';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
 }).catch(e=>{if(state.view===kind)$('content').textContent=e.message;});
 return true;
}
function mileageWorkbook(items){
 const columns=['Date','From','To','Purpose','Miles','Rate (£/mile)','Amount (£)','Claimed'];
 const cell=(i,j,v)=>{const ref=String.fromCharCode(65+j)+i;return typeof v==='number'?'<c r="'+ref+'"><v>'+v+'</v></c>':'<c r="'+ref+'" t="inlineStr"><is><t xml:space="preserve">'+workbookXML(v??'')+'</t></is></c>';};
 const row=(i,vals)=>'<row r="'+i+'">'+vals.map((v,j)=>cell(i,j,v)).join('')+'</row>';
 const body=row(1,columns)+items.map((r,i)=>row(i+2,[r.date,r.origin,r.destination,r.purpose,r.miles,r.rate,r.rate==null?'':Math.round(r.miles*r.rate*100)/100,r.claimed?'Yes':'No'])).join('');
 const last=items.length+1;
 const totals='<row r="'+(last+1)+'">'+cell(last+1,3,'Total')+'<c r="E'+(last+1)+'"><f>SUM(E2:E'+last+')</f></c><c r="G'+(last+1)+'"><f>SUM(G2:G'+last+')</f></c></row>';
 const ns='http://schemas.openxmlformats.org/spreadsheetml/2006/main',rel='http://schemas.openxmlformats.org/officeDocument/2006/relationships',pkg='http://schemas.openxmlformats.org/package/2006/relationships';
 return zipFiles({'[Content_Types].xml':'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>','_rels/.rels':'<Relationships xmlns="'+pkg+'"><Relationship Id="rId1" Type="'+rel+'/officeDocument" Target="xl/workbook.xml"/></Relationships>','xl/workbook.xml':'<workbook xmlns="'+ns+'" xmlns:r="'+rel+'"><sheets><sheet name="Mileage" sheetId="1" r:id="rId1"/></sheets></workbook>','xl/_rels/workbook.xml.rels':'<Relationships xmlns="'+pkg+'"><Relationship Id="rId1" Type="'+rel+'/worksheet" Target="worksheets/sheet1.xml"/></Relationships>','xl/worksheets/sheet1.xml':'<worksheet xmlns="'+ns+'"><sheetData>'+body+totals+'</sheetData><autoFilter ref="A1:H'+last+'"/></worksheet>'});
}
