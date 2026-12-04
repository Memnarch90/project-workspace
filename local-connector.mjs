import {McpServer} from '@modelcontextprotocol/sdk/server/mcp.js';
import {StdioServerTransport} from '@modelcontextprotocol/sdk/server/stdio.js';
import {z} from 'zod';
import {openLocalWorkspace} from './local-database.mjs';
import {workspace} from './store.mjs';
import {travelLearning} from './travel-learning.mjs';
import {deleteContent,deletableKinds} from './delete-content.mjs';
import {knowledge,knowledgeId,botProposalInput} from './knowledge.mjs';

const {db,owner}=openLocalWorkspace();
const service=workspace(db,owner),travel=travelLearning(db,owner),library=knowledge(db,owner);
const server=new McpServer({name:'Project Workspace local',version:'1.5.0'});
const actor='connector:local-stdio';
const id=z.string().min(1).max(100),op=z.string().min(8).max(100);
const version=z.number().int().nonnegative();
const entry={id:id.optional(),expected_version:version.optional(),date:z.string(),status:z.enum(['Booked','Completed','Cancelled']),operation_id:op};
function register(name,description,inputSchema,handler,destructive=false,readOnly=true){
 server.registerTool(name,{description,inputSchema,annotations:{readOnlyHint:readOnly,destructiveHint:destructive,idempotentHint:true,openWorldHint:false}},async args=>{
  try{return {content:[{type:'text',text:JSON.stringify(await handler(args))}]};}
  catch(error){return {isError:true,content:[{type:'text',text:JSON.stringify({error:error.message})}]};}
 });
}
register('list_projects','List projects in the local workspace.',{},()=>service.projects());
register('list_workstreams','List project workstreams.',{},()=>service.streams());
register('find_tasks','Find tasks. Use my_day to see the active My Day list.',{view:z.enum(['all','active','next','waiting','completed','milestones','my_day']).optional(),query:z.string().max(180).optional(),after_id:id.optional(),project_id:id.optional()},args=>service.findTasks(args));
register('get_task','Read one task and its details.',{task_id:id},args=>service.getTask(args.task_id));
register('list_travel','List journeys and mileage settings.',{},async()=>({items:await travel.list('travel'),settings:await travel.settings()}));
register('list_cpd','List CPD activities, hours and linked site visits.',{},()=>travel.learning());
if(process.env.WORKSPACE_CONNECTOR_WRITE==='1'){
 register('save_travel','Create or edit a journey. Supply current version on edits.',{...entry,origin:z.string(),destination:z.string(),purpose:z.string().optional(),miles:z.number().nonnegative(),rate:z.number().nonnegative().nullable().optional(),claimed:z.boolean().optional(),idp_linked:z.boolean().optional()},args=>travel.save('travel',args,actor),false,false);
 register('save_cpd','Create or edit a learning activity. Supply current version on edits.',{...entry,title:z.string(),hours:z.number().nonnegative(),category:z.string().optional(),notes:z.string().optional()},args=>travel.save('cpd',args,actor),false,false);
 register('save_mileage_settings','Set the workspace currency and default rate for new journeys.',{currency:z.string().length(3),default_rate:z.number().nonnegative().nullable(),expected_version:version,operation_id:op},args=>travel.saveSettings(args,actor),false,false);
 register('set_my_day','Add a task to My Day or remove it for the current workspace day.',{task_id:id,selected:z.boolean(),operation_id:op},args=>service.write('set_focus',args,args.operation_id,actor),false,false);
 register('propose_knowledge','Propose an Internal Knowledge article or revision for owner review.',botProposalInput.shape,args=>library.propose(args,{actor,bot:true}),false,false);
 register('list_pending_knowledge','List pending proposals shared with the connector.',{},()=>library.proposals(true));
 if(process.env.WORKSPACE_CONNECTOR_KNOWLEDGE_APPROVE==='1'){
  register('approve_knowledge','Publish a shared proposal from a different author at its reviewed base version.',{proposal_id:knowledgeId,expected_version:version},args=>library.decide({id:args.proposal_id,decision:'approve'},{...args,actor,client_id:'local-stdio'}),false,false);
 }
 if(process.env.WORKSPACE_CONNECTOR_DELETE==='1'){
  register('delete_content','Archive or delete a record using its current version and operation ID.',{kind:z.enum(deletableKinds),id,expected_version:version,child_id:id.optional(),operation_id:op},args=>deleteContent(db,owner,actor,args),true,false);
 }
}
const transport=new StdioServerTransport();
await server.connect(transport);
server.onclose=()=>db.close();
