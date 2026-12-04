import {mkdirSync,readFileSync} from 'node:fs';
import {homedir} from 'node:os';
import path from 'node:path';
import {sqliteAdapter} from './sqlite-adapter.mjs';

export function openLocalWorkspace(){
 const owner=process.env.WORKSPACE_OWNER||'local-owner';
 const file=process.env.WORKSPACE_DB||path.join(process.env.WORKSPACE_INSTALL||path.join(process.env.LOCALAPPDATA||homedir(),'project-workspace-share'),'workspace.sqlite3');
 mkdirSync(path.dirname(file),{recursive:true});
 const db=sqliteAdapter(file);
 db.exec(readFileSync(new URL('./schema.sql',import.meta.url),'utf8'));
 return {db,owner};
}
