'use strict';
const WindowAppearance=(()=>{
 const options=import('/appearance-options.mjs');
 const storageKey='workspace.appearance';
 let current, mode='local', ready=Promise.resolve();
 function setLogo(image,logo){
  image.hidden=logo===null||logo==='none';
  if(image.hidden){image.removeAttribute('src');return;}
  image.src=logo;
 }
 function apply(choice){
  document.documentElement.dataset.workspaceTheme=choice.theme;
  document.documentElement.dataset.workspaceMode=choice.mode;
  const logo=$('workspaceLogo');
  if(logo){
   setLogo(logo,choice.logo);
   logo.parentElement.hidden=choice.logo==='none';
   $('logoPlaceholder').hidden=choice.logo!==null;
  }
  document.querySelectorAll('#workspaceNav button[data-view]').forEach(button=>{
   button.hidden=button.dataset.view!=='dashboard'&&choice.hidden.includes(button.dataset.view);
  });
  document.querySelectorAll('#workspaceNav .nav-group').forEach(group=>{
   group.hidden=!Array.from(group.querySelectorAll('button')).some(button=>!button.hidden);
  });
 }
 function load(value){
  mode=value;
  return ready=loadSaved();
 }
 async function loadSaved(){
  try{
   const {normalizeAppearance}=await options;
   const stored=mode==='cloud'?await api('/api/appearance'):JSON.parse(localStorage.getItem(storageKey));
   current=normalizeAppearance(stored);
   apply(current);
  }catch(error){announce('Appearance could not load: '+error.message);}
 }
 function artworkBounds(ctx,width,height){
  const {data}=ctx.getImageData(0,0,width,height);
  const almostWhite=i=>data[i+3]>=240&&Math.min(data[i],data[i+1],data[i+2])>=244;
  const corners=[0,4*(width-1),4*width*(height-1),4*(width*height-1)];
  const whiteMargin=corners.every(almostWhite);
  let x1=width,x2=-1,y1=height,y2=-1;
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
   const i=4*(y*width+x);
   if(data[i+3]<24||(whiteMargin&&almostWhite(i)))continue;
   x1=Math.min(x1,x);x2=Math.max(x2,x);y1=Math.min(y1,y);y2=Math.max(y2,y);
  }
  if(x2<0)throw Error('No visible artwork was found in that image.');
  return {x:x1,y:y1,w:x2-x1+1,h:y2-y1+1};
 }
 async function centreLogo(file,limits){
  if(!['image/png','image/jpeg','image/webp'].includes(file.type))throw Error('Choose a PNG, JPEG or WebP image.');
  if(!file.size||file.size>limits.maxLogoUploadBytes)throw Error('Choose an image up to 1 MB.');
  const image=await createImageBitmap(file).catch(()=>{throw Error('This image could not be opened. Choose a PNG, JPEG or WebP file.');});
  try{
   const source=document.createElement('canvas');
   const inspectScale=Math.min(1,512/Math.max(image.width,image.height));
   source.width=Math.max(1,Math.round(image.width*inspectScale));
   source.height=Math.max(1,Math.round(image.height*inspectScale));
   const sourceCtx=source.getContext('2d',{willReadFrequently:true});
   sourceCtx.drawImage(image,0,0,source.width,source.height);
   const box=artworkBounds(sourceCtx,source.width,source.height);
   const frame=document.createElement('canvas'),size=limits.logoPixels;
   frame.width=frame.height=size;
   const scale=Math.min((size-20)/box.w,(size-20)/box.h);
   const w=box.w*scale,h=box.h*scale;
   frame.getContext('2d').drawImage(source,box.x,box.y,box.w,box.h,(size-w)/2,(size-h)/2,w,h);
   const output=frame.toDataURL('image/png');
   if(!limits.isLogoImage(output))throw Error('This logo could not be saved within the 160 KB limit.');
   return output;
  }finally{image.close();}
 }
 function setOptions(select,items,selected){
  for(const [value,label] of Object.entries(items))select.add(new Option(Array.isArray(label)?label[0]:label,value,value===selected,value===selected));
 }
 async function open(){
  await ready;
  const settings=await options;
  current??=settings.normalizeAppearance(null);
  const dialog=toolsDialog('Appearance', '<form id="workspaceAppearance"><div class="appearance-choices"><label>Colour scheme<select name="theme"></select></label><label>Display mode<select name="mode"></select></label></div><fieldset><legend>Workspace logo</legend><div class="appearance-logo"><img alt="Logo preview"><div><label>Update logo<input name="logoUpload" type="file" accept="image/png,image/jpeg,image/webp"></label><p class="sub">PNG, JPEG or WebP up to 1 MB. Artwork is centred and reduced automatically.</p><div class="appearance-logo-actions"><button type="button" data-remove-logo>Remove logo</button><button type="button" data-centre-logo>Centre logo</button><button type="button" data-save-logo>Save logo</button></div></div></div><input type="hidden" name="logoAction"><p data-logo-status role="status"></p></fieldset><fieldset><legend>Show in sidebar</legend><div class="appearance-items"></div></fieldset><p class="sub">Dashboard and Settings stay available.</p><button type="submit">Save appearance</button></form>');
  const form=dialog.querySelector('form'),grid=form.querySelector('.appearance-items');
  const preview=form.querySelector('.appearance-logo img'),picker=form.elements.logoUpload;
  const status=form.querySelector('[data-logo-status]'),submit=form.querySelector('button[type=submit]');
  const centreButton=form.querySelector('[data-centre-logo]'),removeButton=form.querySelector('[data-remove-logo]'),saveLogoButton=form.querySelector('[data-save-logo]');
  let draftLogo=current.logo,sourceFile,sequence=0,busy=false;
  setOptions(form.elements.theme,settings.themes,current.theme);
  setOptions(form.elements.mode,settings.modes,current.mode);
  function updateLogoPreview(){
   setLogo(preview,draftLogo);
   preview.parentElement.classList.toggle('without-logo',preview.hidden);
   removeButton.disabled=draftLogo==='none'||busy;
   centreButton.disabled=preview.hidden||busy;
   saveLogoButton.disabled=busy||draftLogo===current.logo;
   submit.disabled=busy;
  }
  updateLogoPreview();
  if(preview.hidden)status.textContent='No logo selected.';
  for(const button of document.querySelectorAll('#workspaceNav button[data-view]:not([data-view=dashboard])')){
   const label=document.createElement('label'),checkbox=document.createElement('input');
   checkbox.type='checkbox';
   checkbox.name='visible';
   checkbox.value=button.dataset.view;
   checkbox.checked=!current.hidden.includes(button.dataset.view);
   label.append(checkbox,document.createTextNode(button.textContent.trim().replace(/ \(\d+\)$/,'')));
   grid.append(label);
  }
  async function prepareLogo(getImage){
   const attempt=++sequence;
   busy=true;
   updateLogoPreview();
   status.textContent='Centring logo…';
   try{
    const file=await getImage();
    const result=await centreLogo(file,settings);
    if(attempt!==sequence||!dialog.open||!form.isConnected)return;
    sourceFile=file;
    draftLogo=result;
    form.elements.logoAction.value=draftLogo===current.logo?'':'centre';
    refreshFormState(form);
    status.textContent='Logo centred. Select Save logo to apply it.';
   }catch(error){
    if(attempt===sequence){picker.value='';status.textContent=error.message;}
   }finally{
    if(attempt===sequence){busy=false;updateLogoPreview();}
   }
  }
  picker.addEventListener('change',()=>{
   const file=picker.files[0];
   if(file)void prepareLogo(()=>file);
  });
  centreButton.onclick=()=>prepareLogo(async()=>{
   if(sourceFile)return sourceFile;
   if(draftLogo){
    const png=atob(draftLogo.split(',')[1]);
    return new Blob([Uint8Array.from(png,char=>char.charCodeAt(0))],{type:'image/png'});
   }
   throw Error('Choose a logo first.');
  });
  removeButton.onclick=()=>{
   picker.value='';
   sourceFile=undefined;
   draftLogo='none';
   form.elements.logoAction.value=draftLogo===current.logo?'':'remove';
   updateLogoPreview();
   refreshFormState(form);
   status.textContent='Logo removed from preview. Select Save logo to apply it.';
  };
  async function save(next){
   if(mode==='cloud')current=settings.normalizeAppearance(await api('/api/appearance',next));
   else{
    current=settings.normalizeAppearance({...current,...next});
    localStorage.setItem(storageKey,JSON.stringify(current));
   }
   apply(current);
  }
  saveLogoButton.onclick=async()=>{
   busy=true;
   updateLogoPreview();
   try{
    await save({theme:current.theme,mode:current.mode,hidden:current.hidden,logo:draftLogo});
    draftLogo=current.logo;
    form.elements.logoAction.value='';
    refreshFormState(form);
    status.textContent=preview.hidden?'Logo removed.':'Logo saved.';
   }catch(error){status.textContent=error.message;}
   finally{busy=false;updateLogoPreview();}
  };
  form.onsubmit=async event=>{
   event.preventDefault();
   if(busy)return;
   busy=true;
   updateLogoPreview();
   const next={theme:form.elements.theme.value,mode:form.elements.mode.value,hidden:Array.from(grid.querySelectorAll('input:not(:checked)'),box=>box.value)};
   if(draftLogo!==current.logo)next.logo=draftLogo;
   try{
    await save(next);
    if(current.hidden.includes(state.view))goView('dashboard');
    dialog.close();
    announce('Appearance saved.');
   }catch(error){dialog.querySelector('#toolsError').textContent=error.message;}
   finally{busy=false;updateLogoPreview();}
  };
 }
 document.addEventListener('click',event=>{if(event.target.closest('#appearanceSettings'))open().catch(error=>announce(error.message));});
 return {load};
})();
