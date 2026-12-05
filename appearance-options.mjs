export const themes = {
 green: ['Meadow Green','#276544','#eaf5ec','#cfebd6','#99dfae'],
 purple: ['Plum Velvet','#6435a5','#f3ebfb','#e7daf8','#d4acfc'],
 paris: ['Paris Green','#14664f','#e6f5ee','#c8eadb','#89dec1'],
 harbour: ['Blue Harbour','#20588a','#eaf3fb','#d3e9fb','#9bcfff'],
 slate: ['Slate Horizon','#445774','#edf1f7','#dce5f0','#b4c8e7'],
 rose: ['Rose Quartz','#8a3e65','#faedf4','#f5d8e8','#f0acd2'],
 terracotta: ['Terracotta','#934729','#f9ede7','#f4ddd0','#ffb597'],
 golden: ['Golden Hour','#795513','#fbf3df','#f7e6b9','#f4cc79'],
 lavender: ['Lavender Mist','#62519e','#f0edfb','#e7dff8','#c5b7ff'],
 forest: ['Forest Canopy','#41642e','#eef4e8','#dceacb','#b8dc92']
};
export const modes = {light:'Light',dark:'Dark',system:'Match device'};
export const optionalViews = ['day','todo','notes','people','travel','cpd','knowledge','plan','case','timeline','risks','reminders','weekly','next','waiting','completed','export','templates','backup'];
export const maxLogoUploadBytes = 1024 * 1024;
export const maxLogoStoredBytes = 160 * 1024;
export const logoPixels = 192;
const pngPrefix='data:image/png;base64,';

export function isLogoImage(value){
 if(typeof value!=='string'||!value.startsWith(pngPrefix))return false;
 const encoded=value.slice(pngPrefix.length);
 if(encoded.length>Math.ceil(maxLogoStoredBytes/3)*4||!/^[A-Za-z0-9+/]+={0,2}$/.test(encoded))return false;
 try{
  const bytes=Uint8Array.from(atob(encoded),char=>char.charCodeAt(0));
  if(bytes.length<45||bytes.length>maxLogoStoredBytes||![137,80,78,71,13,10,26,10,0,0,0,13,73,72,68,82].every((n,i)=>bytes[i]===n))return false;
  const view=new DataView(bytes.buffer);
  return view.getUint32(16)===logoPixels&&view.getUint32(20)===logoPixels;
 }catch{return false;}
}
export function normalizeAppearance(value){
 const source=value&&typeof value==='object'?value:{};
 return {
  theme:Object.hasOwn(themes,source.theme)?source.theme:'purple',
  mode:Object.hasOwn(modes,source.mode)?source.mode:'system',
  hidden:Array.isArray(source.hidden)?[...new Set(source.hidden.filter(view=>optionalViews.includes(view)))]:[],
  logo:source.logo==='none'||isLogoImage(source.logo)?source.logo:null
 };
}
export function paletteCss(){
 return Object.entries(themes).map(([id,[,accent,soft,header,darkAccent]])=>{
  const selector='html[data-workspace-theme="'+id+'"]';
  return selector+'{--appearance-accent:light-dark('+accent+','+darkAccent+');--appearance-soft:light-dark('+soft+',color-mix(in srgb,'+darkAccent+' 10%,#1d242a));--appearance-header:light-dark('+header+',color-mix(in srgb,'+darkAccent+' 16%,#1d242a));}';
 }).join('\n');
}
