import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { doctor, executable } from '../core/doctor.ts';
import { prepare, prepareProfile } from '../core/profiles.ts';
import { plan } from './poc.ts';
import { Store } from './cli-store.ts';
import { Cmux } from './cmux.ts';
import { Manager } from './manager.ts';
import { DeckError } from '../core/errors.ts';

const help = `AgentDeck — experimental local CLI

  doctor                          Inspect local tools; no credentials read
  init | prepare                  Create private profiles A/B + metadata DB
  plan                            Print candidate launch plans; no execution
  profiles                        List registered aliases (auth unverified)
  profile-add <alias>              Register another profile, e.g. account-c
  start <alias> --experimental     Launch official agy in an owned cmux workspace
        [--cwd <directory>] [--prompt-file <file>]
  sessions                        List owned sessions; no terminal scraping
  focus <session-id>               Select the owned cmux workspace
  stop <session-id>                Close the owned workspace and its processes
  reconcile                       Check workspace presence/title, not agent readiness
  resolve-unknown <session-id> --confirmed-closed
                                  Release a reservation after manual inspection

Global: --data-dir <directory>     Default: repository/.agentdeck
Run start/focus/stop/reconcile from a cmux terminal with socket access.
No auth isolation guarantee. No account rotation. Read docs/manual-testing.md.
`;

let store: Store | undefined;
const print = (value: unknown) => console.log(JSON.stringify(value,null,2));
try {
  const { values, positionals } = parseArgs({ options: {
    help: { type:'boolean', short:'h' }, 'data-dir':{type:'string'},
    experimental:{type:'boolean'}, cwd:{type:'string'}, 'prompt-file':{type:'string'},
    'confirmed-closed':{type:'boolean'},
  }, allowPositionals:true, strict:true });
  const [command,...args] = positionals;
  const root = resolve(values['data-dir'] ?? fileURLToPath(new URL('../../.agentdeck',import.meta.url)));
  if (values.help || !command) { console.log(help); }
  else {
    const argCount: Record<string, number> = {doctor:0,init:0,prepare:0,plan:0,profiles:0,'profile-add':1,start:1,sessions:0,focus:1,stop:1,reconcile:0,'resolve-unknown':1};
    if (!(command in argCount) || args.length!==argCount[command]) throw new DeckError('USAGE','Invalid command or argument count. Run with --help.');
    if (command!=='start' && (values.experimental || values.cwd || values['prompt-file'])) throw new DeckError('USAGE','Launch options apply only to start.');
    if (command!=='resolve-unknown' && values['confirmed-closed']) throw new DeckError('USAGE','--confirmed-closed applies only to resolve-unknown.');
    if (command==='doctor') print(doctor());
    else if (command==='plan') {
      const agy=executable('agy');
      if (!agy) throw new DeckError('AGY_MISSING','Install official agy first.');
      print(plan(root,agy));
    } else {
      store=new Store(root);
      if (command==='init' || command==='prepare') {
        const profiles=prepare(root);
        profiles.forEach(p=>store!.addProfile(p.id));
        print({status:'PREPARED_NOT_AUTHENTICATED',profiles});
      } else if (command==='profile-add') {
        const profile=prepareProfile(root,args[0]); store.addProfile(profile.id);
        print({id:profile.id,auth_state:'unverified'});
      } else if (command==='profiles') print(store.profiles());
      else if (command==='sessions') print(store.sessions());
      else if (command==='resolve-unknown') {
        const session=store.session(args[0]);
        if (session.state!=='unknown' || values['confirmed-closed']!==true) throw new DeckError('MANUAL_CHECK_REQUIRED','Only an unknown session can be released. Inspect cmux manually, close its workspace, then use --confirmed-closed.');
        print({verification:'USER_CONFIRMED_CLOSED',session:store.state(session.id,'closed')});
      }
      else {
        const cmux=executable('cmux');
        if (!cmux) throw new DeckError('CMUX_MISSING','Install and launch official cmux first.');
        const agy=executable('agy');
        if (command==='start' && !agy) throw new DeckError('AGY_MISSING','Install official agy first.');
        const manager=new Manager(root,store,new Cmux(cmux),agy ?? '/unused');
        if (command==='start') print({authIsolation:'UNVERIFIED',session:manager.start(args[0],{experimental:values.experimental===true,cwd:values.cwd,promptFile:values['prompt-file']})});
        else if (command==='focus') print(manager.focus(args[0]));
        else if (command==='stop') print(manager.stop(args[0]));
        else print(manager.reconcile());
      }
    }
  }
} catch (error) {
  const safe=error instanceof DeckError?{code:error.code,message:error.message}:{code:'COMMAND_FAILED',message:'Check command usage, executable compatibility and private data-directory permissions. No raw subprocess output was logged.'};
  console.error(JSON.stringify(safe)); process.exitCode=1;
} finally { store?.close(); }
