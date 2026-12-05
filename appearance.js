'use strict';
const WindowAppearance=(()=>{
 const defaults={theme:'purple',hidden:[]};
 let current=defaults, mode='local';
 const storageKey='workspace.appearance';
 const apply=choice=>{
  document.documentElement.dataset.workspaceTheme=choice.theme;
  const entries=document.querySelectorAll('#workspaceNav button[data-view]');
  entries.forEach(button=>button.hidden=button.dataset.view!=='dashboard'&&choice.hidden.includes(button.dataset.view));
  document.querySelectorAll('#workspaceNav .nav-group').forEach(group=>{
   group.hidden=!Array.from(group.querySelectorAll('button')).some(button=>!button.hidden);
  });
 };
 async function load(value){
  mode=value;
  try{
   const stored=mode==='cloud'?await api('/api/appearance'):JSON.parse(localStorage.getItem(storageKey));
   if(stored&&['green','purple'].includes(stored.theme)&&Array.isArray(stored.hidden))current=stored;
   apply(current);
  }catch(error){announce('Appearance could not load: '+error.message);}
 }
 async function open(){
  const d=toolsDialog('Appearance', '<form id="workspaceAppearance"><label>Colour scheme<select name="theme"><option value="green">Green</option><option value="purple">Purple</option></select></label><fieldset><legend>Show in sidebar</legend><div class="appearance-items"></div></fieldset><p class="sub">Dashboard and Settings stay available.</p><button type="submit">Save appearance</button></form>');
  const form=d.querySelector('form'),grid=form.querySelector('.appearance-items');
  form.elements.theme.value=current.theme;
  for(const button of document.querySelectorAll('#workspaceNav button[data-view]:not([data-view=dashboard])')){
   const name=button.dataset.view;
   const label=document.createElement('label'),checkbox=document.createElement('input');
   checkbox.type='checkbox';
   checkbox.name='visible';
   checkbox.value=name;
   checkbox.checked=!current.hidden.includes(name);
   label.append(checkbox,document.createTextNode(button.textContent.trim().replace(/ \\(\\d+\\)$/,'')));
   grid.append(label);
  }
  form.onsubmit=async event=>{
   event.preventDefault();
   const submit=form.querySelector('button[type=submit]');
   submit.disabled=true;
   const next={theme:form.elements.theme.value,hidden:Array.from(grid.querySelectorAll('input:not(:checked)'),box=>box.value)};
   try{
    if(mode==='cloud')current=await api('/api/appearance',next);
    else{localStorage.setItem(storageKey,JSON.stringify(next));current=next;}
    apply(current);
    if(current.hidden.includes(state.view))goView('dashboard');
    d.close();
    announce('Appearance saved.');
   }catch(error){d.querySelector('#toolsError').textContent=error.message;submit.disabled=false;}
  };
 }
 document.addEventListener('click',event=>{if(event.target.closest('#appearanceSettings'))open();});
 return {load};
})();
