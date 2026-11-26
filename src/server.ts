import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { createWorkspaceService } from './workspace/http.ts';

const root=resolve(process.env.AGENTDECK_DATA_DIR??fileURLToPath(new URL('../.agentdeck',import.meta.url)));
const port=Number(process.env.AGENTDECK_PORT??4317);
if(!Number.isInteger(port)||port<1024||port>65535)throw new Error('AGENTDECK_PORT must be 1024–65535.');
const service=createWorkspaceService({root,development:process.env.AGENTDECK_DEV==='1',assets:fileURLToPath(new URL('../dist/web',import.meta.url))});
service.server.on('error',()=>{console.error('AgentDeck could not bind its loopback port. Check for an existing service.');service.store.close();process.exitCode=1;});
service.server.listen(port,'127.0.0.1',()=>{console.log(`AgentDeck local workspace: http://127.0.0.1:${port}`);console.log('SQLite connected. Provider runtime not connected; instructions remain queued.');});
let closing=false;
for(const signal of ['SIGINT','SIGTERM'] as const)process.on(signal,()=>{if(closing)return;closing=true;void service.close().then(()=>process.exit(0),()=>process.exit(1));});
