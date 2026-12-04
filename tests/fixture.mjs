// Local only: never deploy this GitHub identity test double.
import {createWorker} from '../worker.mjs';
import schema from '../schema.sql';
import migration from '../migrations/0014-travel-learning-and-reset.sql';
const worker=createWorker(async(url,options)=>{
 new Request(url,options);
 if(url==='https://github.com/login/oauth/access_token')return Response.json({access_token:options.body.get('code'),scope:''});
 if(url==='https://api.github.com/user')return Response.json({id:options.headers.Authorization==='Bearer owner-fixture'?100001:123});
 throw Error('Unexpected upstream');
});
// Apply the release migration to the previous schema through the D1 binding.
const singleLine=sql=>sql.replace(/^\s*--.*$/gm,'').replace(/\s+/g,' ');
const previousSchema=schema.slice(0,schema.indexOf('CREATE TABLE IF NOT EXISTS travel_entries'));
export default {async fetch(request,env,ctx){
 await env.DB.exec(singleLine(previousSchema));
 await env.DB.exec(singleLine(migration));
 return worker.fetch(request,env,ctx);
}};
