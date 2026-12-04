import {spawn} from 'node:child_process';
import {randomBytes,createHash} from 'node:crypto';
import {homedir} from 'node:os';
import {mkdir,open,readFile,unlink,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';

const root=fileURLToPath(new URL('.',import.meta.url));
const instance=createHash('sha256').update(process.platform==='win32'?root.toLowerCase():root).digest('hex').slice(0,20);
const runtime=path.join(process.env.LOCALAPPDATA||homedir(),'project-workspace-share','portable',instance);
const stateFile=path.join(runtime,'server.json');
const lockFile=path.join(runtime,'launch.lock');
const port=Number(process.env.WORKSPACE_PORT||8767);
const localAddress=value=>'http://127.0.0.1:'+value;
const command=process.argv[2];
const database=process.env.WORKSPACE_DB||path.join(process.env.WORKSPACE_INSTALL||root,'workspace.sqlite3');

async function request({token,port},method='GET'){
 try{
  const response=await fetch(localAddress(port)+'/_portable/control',{method,headers:{Authorization:'Bearer '+token},signal:AbortSignal.timeout(800)});
  return response.ok;
 }catch{return false;}
}
async function activeServer(){
 try{
  const info=JSON.parse(await readFile(stateFile,'utf8'));
  if(!/^[a-f0-9]{64}$/.test(info.token)||!Number.isInteger(info.port)||info.port<1||info.port>65535)return null;
  return await request(info)?info:null;
 }catch(error){if(error.code==='ENOENT'||error instanceof SyntaxError)return null;throw error;}
}
async function start(){
 await mkdir(runtime,{recursive:true,mode:0o700});
 let lock;
 for(let attempt=0;attempt<45;attempt++){
  const active=await activeServer();
  if(active)return active.port;
  try{lock=await open(lockFile,'wx',0o600);break;}
  catch(error){if(error.code!=='EEXIST')throw error;}
  await delay(250);
 }
 if(!lock)throw Error('A startup may be in progress. If the app is closed and the lock is stale, remove the launch lock at '+lockFile+'.');
 try{
  const active=await activeServer();
  if(active)return active.port;
  const token=randomBytes(32).toString('hex');
  const info={token,port};
  await writeFile(stateFile,JSON.stringify(info),{mode:0o600});
  const log=await open(path.join(runtime,'server.log'),'a',0o600);
  try{
   const child=spawn(process.execPath,[path.join(root,'server.mjs')],{
    cwd:root,detached:true,windowsHide:true,stdio:['ignore',log.fd,log.fd],
    env:{...process.env,WORKSPACE_DB:database,WORKSPACE_PORTABLE_CONTROL:token}
   });
   let failure;
   child.once('error',error=>{failure=error;});
   child.once('exit',code=>{failure=Error('The server exited with code '+code+'. Check '+path.join(runtime,'server.log')+'.');});
   child.unref();
   for(let attempt=0;attempt<40;attempt++){
    if(failure)throw failure;
    if(await request(info))return port;
    await delay(250);
   }
   throw Error('The server did not become ready. Check '+path.join(runtime,'server.log')+'.');
  }finally{await log.close();}
 }finally{
  await lock.close();
  await unlink(lockFile);
 }
}
async function stop(){
 const info=await activeServer();
 if(!info){console.log('No portable workspace is running for this installation.');return;}
 if(!await request(info,'POST'))throw Error('The running workspace did not accept shutdown.');
 for(let attempt=0;attempt<40;attempt++){
  if(!await request(info)){console.log('Workspace stopped.');return;}
  await delay(250);
 }
 throw Error('The workspace is still closing. Try Stop again.');
}
try{
 if(command==='start'||command==='open'){
  if(!Number.isInteger(port)||port<1||port>65535)throw Error('WORKSPACE_PORT must be a port from 1 to 65535.');
  const origin=localAddress(await start());
  console.log('Project Workspace is ready at '+origin);
  if(command==='open'&&process.platform==='win32'){
   const child=spawn('explorer.exe',[origin],{windowsHide:true,detached:true,stdio:'ignore'});
   child.on('error',error=>console.error(error.message));
   child.unref();
  }
 }else if(command==='stop')await stop();
 else throw Error('Use start, open or stop.');
}catch(error){console.error(error.message);process.exitCode=1;}
