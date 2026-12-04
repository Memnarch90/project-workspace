import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const excludedBrand=new RegExp('fed'+'ex','i');
function unzip(bytes){
 const data=new Uint8Array(bytes),view=new DataView(data.buffer,data.byteOffset,data.byteLength),out={};let i=0;
 while(i+30<=data.length&&view.getUint32(i,true)===0x04034b50){
  assert.equal(view.getUint16(i+8,true),0,'expected stored ZIP entries');
  const size=view.getUint32(i+18,true),n=view.getUint16(i+26,true),extra=view.getUint16(i+28,true),start=i+30+n+extra;
  out[new TextDecoder().decode(data.slice(i+30,i+30+n))]=data.slice(start,start+size);i=start+size;
 }
 assert.ok(Object.keys(out).length);return out;
}
function checkWorkbook(bytes){
 const entries=unzip(bytes);assert.ok(entries['xl/workbook.xml']);
 for(const [name,data] of Object.entries(entries)){
  assert.doesNotMatch(name,excludedBrand);
  assert.doesNotMatch(name,/(?:^|\/)(?:media|embeddings|fonts|printerSettings)\/|\.(?:ttf|otf|woff2?|bin)$/i,'no bundled logos, fonts or binary assets');
  const text=new TextDecoder().decode(data);assert.doesNotMatch(text,excludedBrand,name);
  assert.doesNotMatch(text,/TargetMode="External"/,'neutral fixture has no external asset links');
 }
}
test('public project, workstream ZIP and knowledge workbooks contain no excluded branding or embedded assets',async()=>{
 const context=vm.createContext({Blob,TextEncoder,Uint8Array,DataView,Date,Intl});
 for(const file of ['export-template.js','export.js','knowledge-export.js'])vm.runInContext(readFileSync(new URL('../'+file,import.meta.url),'utf8'),context);
 const tasks=[{title:'Synthetic action',type:'Task',status:'Not Started',owner:'Example Owner',notes:'Example notes',start:'2026-11-21',due:'2026-11-28'}];
 for(const items of [[],tasks])checkWorkbook(await context.createPlanWorkbook(items,'Example project',{risks:[]}).arrayBuffer());
 const child=new Uint8Array(await context.createPlanWorkbook(tasks,'Example project',{workstreamName:'Example workstream',risks:[]}).arrayBuffer());
 const archive=unzip(await context.zipFiles({'Example workstream.xlsx':child},'application/zip').arrayBuffer());
 for(const data of Object.values(archive))checkWorkbook(data);
 checkWorkbook(await context.createKnowledgeWorkbook({revisions:[],audit:[]}).arrayBuffer());
});

test('mileage export uses safe literal cells, numeric rates and reimbursement formulas',async()=>{
 const context=vm.createContext({Blob,TextEncoder,Uint8Array,DataView,Date,Intl});
 for(const file of ['export.js','travel-learning-ui.js'])vm.runInContext(readFileSync(new URL('../'+file,import.meta.url),'utf8'),context);
 const items=[
  {date:'2026-12-04',origin:'=1+1',destination:'Example & Co',purpose:'@sample',miles:12.5,rate:.4,claimed:1},
  {date:'2026-12-05',origin:'-2+2',destination:'+EXAMPLE',purpose:'Fictional journey',miles:7,rate:null,claimed:0}
 ];
 const bytes=await context.mileageWorkbook(items,'EUR').arrayBuffer();
 checkWorkbook(bytes);
 const sheet=new TextDecoder().decode(unzip(bytes)['xl/worksheets/sheet1.xml']);
 assert.ok(sheet.includes('<c r="A2" s="2"><v>'+((Date.parse(items[0].date)-Date.UTC(1899,11,30))/86400000)+'</v>'));
 assert.ok(sheet.includes('<t xml:space="preserve">=1+1</t>'));
 assert.ok(sheet.includes('Example &amp; Co'));
 assert.ok(sheet.includes('<c r="E2" s="3"><v>12.5</v>'));
 assert.ok(sheet.includes('<c r="F2" s="5"><v>0.4</v>'));
 assert.ok(sheet.includes('<f>IF(ISNUMBER(F2),ROUND(E2*F2,2),&quot;&quot;)</f><v>5</v>'));
 assert.ok(sheet.includes('<f>SUM(E2:E3)</f><v>19.5</v>'));
 assert.ok(sheet.includes('<f>SUM(G2:G3)</f><v>5</v>'));
 assert.equal(sheet.split('<f>').length,5);
});
