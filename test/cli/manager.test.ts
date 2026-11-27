import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, realpathSync, rmSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { Store } from '../../src/cli/cli-store.ts';
import { Cmux } from '../../src/cli/cmux.ts';
import type { Runner } from '../../src/cli/cmux.ts';
import { Manager } from '../../src/cli/manager.ts';
import { candidateCommand } from '../../src/cli/poc.ts';

function fixture() {
  const root=realpathSync(mkdtempSync(join(tmpdir(),'agentdeck-manager-')));
  const store=new Store(root);
  for (const id of ['account-a','account-b','account-c']) store.addProfile(id);
  const windowId=randomUUID();
  let items: Array<{id:string;title:string}>=[];
  const calls: string[][]=[];
  const runner: Runner=(_binary,args)=>{
    calls.push(args);
    if (args[0]==='ping') return {status:0,stdout:'PONG',stderr:''};
    const cmd=args.slice(4);
    let payload: unknown={};
    if(cmd[0]==='create') {
      const id=randomUUID();
      items.push({id,title:cmd[cmd.indexOf('--name')+1]});
      payload={workspace_id:id,window_id:windowId,surface_id:randomUUID()};
    } else if (cmd[0]==='list') payload={workspaces:items};
    else if(cmd[0]==='close') items=items.filter(i=>i.id!==cmd[1]);
    return {status:0,stdout:JSON.stringify(payload),stderr:''};
  };
  const cmux=new Cmux('/fake/cmux',runner);
  const manager=new Manager(root,store,cmux,'/fake/agy');
  return {root,store,cmux,manager,calls,rename:()=>{items[0].title='renamed-by-user';},clear:()=>{items=[];},dispose:()=>{store.close();rmSync(root,{recursive:true});}};
}

test('two account launch, exact focus/stop target, third profile capacity and persisted metadata',()=>{
  const f=fixture();
  try {
    const a=f.manager.start('account-a',{experimental:true});
    const b=f.manager.start('account-b',{experimental:true});
    assert.equal(a.state,'workspace-open');
    assert.notEqual(a.workspace_id,b.workspace_id);
    assert.throws(()=>f.manager.start('account-c',{experimental:true}),{code:'CAPACITY'});
    assert.throws(()=>f.manager.start('account-a',{experimental:true}),{code:'PROFILE_BUSY'});
    f.manager.focus(a.id);
    assert.ok(f.calls.some(args=>args[4]==='select'&&args[5]===a.workspace_id&&args.at(-1)===a.window_id));
    assert.equal(f.manager.stop(a.id).state,'closed');
    assert.equal(f.store.session(b.id).state,'workspace-open');
    assert.equal(f.manager.start('account-c',{experimental:true}).state,'workspace-open');
    const reopened=new Store(f.root);
    try { assert.equal(reopened.sessions().length,3); } finally { reopened.close(); }
    assert.equal(statSync(join(f.root,'metadata.db')).mode&0o777,0o600);
  } finally {f.dispose();}
});

test('launch requires explicit experiment; unavailable socket creates no session',()=>{
  const f=fixture();
  try {
    assert.throws(()=>f.manager.start('account-a',{experimental:false}),{code:'EXPERIMENT_REQUIRED'});
    f.cmux.runner=()=>({status:1,stdout:'',stderr:'Bearer fake-secret'});
    assert.throws(()=>f.manager.start('account-a',{experimental:true}),{code:'CMUX_UNAVAILABLE'});
    assert.equal(f.store.sessions().length,0);
  } finally {f.dispose();}
});

test('uncertain creation holds capacity and never retries or leaks subprocess output',()=>{
  const f=fixture();
  try {
    let creates=0;
    f.cmux.runner=(_binary,args)=>args[0]==='ping'?{status:0,stdout:'PONG',stderr:''}:(creates++,{status:null,stdout:'Bearer fake-secret',stderr:'refresh_token=fake-secret'});
    assert.throws(()=>f.manager.start('account-a',{experimental:true}),error=>!String(error).includes('fake-secret'));
    assert.equal(creates,1);
    assert.equal(f.store.sessions()[0].state,'unknown');
    assert.throws(()=>f.manager.start('account-a',{experimental:true}),{code:'PROFILE_BUSY'});
    assert.equal(creates,1);
    assert.equal(readFileSync(join(f.root,'metadata.db')).includes(Buffer.from('fake-secret')),false);
  } finally {f.dispose();}
});

test('renamed or unowned workspace cannot be focused or closed',()=>{
  const f=fixture();
  try {
    const a=f.manager.start('account-a',{experimental:true});
    f.rename();
    assert.throws(()=>f.manager.stop(a.id),{code:'OWNERSHIP_MISMATCH'});
    assert.throws(()=>f.manager.focus(randomUUID()),{code:'SESSION_NOT_FOUND'});
    assert.equal(f.calls.some(args=>args[4]==='close'),false);
    assert.equal(f.manager.reconcile()[0].state,'unknown');
  } finally {f.dispose();}
});

test('reconcile marks missing workspace closed only after successful list',()=>{
  const f=fixture();
  try {
    f.manager.start('account-a',{experimental:true});
    const normal=f.cmux.runner;
    f.cmux.runner=()=>({status:1,stdout:'',stderr:'no socket'});
    assert.equal(f.manager.reconcile()[0].state,'unknown');
    f.cmux.runner=normal; f.clear();
    assert.equal(f.manager.reconcile()[0].state,'closed');
  } finally {f.dispose();}
});

test('independent database connections enforce the same reservations',()=>{
  const f=fixture(); const second=new Store(f.root);
  try {
    f.store.reserve(randomUUID(),'account-a','/tmp/a');
    second.reserve(randomUUID(),'account-b','/tmp/b');
    assert.throws(()=>f.store.reserve(randomUUID(),'account-c','/tmp/c'),{code:'CAPACITY'});
    assert.equal(second.sessions().length,2);
  } finally {second.close();f.dispose();}
});

test('initial prompt file remains literal through the real POSIX shell',()=>{
  const root=realpathSync(mkdtempSync(join(tmpdir(),'agentdeck-prompt-')));
  try {
    const promptFile=join(root,"prompt's file.txt");
    const prompt='Reply $(id) `whoami` ; "literal"\nsecond line';
    writeFileSync(promptFile,prompt,{mode:0o600});
    const fake=join(root,'fake-agent');
    const output=join(root,'received.json');
    writeFileSync(fake,`#!${process.execPath}\nrequire('node:fs').writeFileSync(${JSON.stringify(output)},JSON.stringify(process.argv.slice(2)))`,{mode:0o700});
    const command=candidateCommand(root,'account-a',fake,{cwd:root,promptFile});
    execFileSync('/bin/sh',['-c',command]);
    assert.deepEqual(JSON.parse(readFileSync(output,'utf8')),['--prompt-interactive',prompt]);
    assert.equal(command.includes(prompt),false);
  } finally {rmSync(root,{recursive:true});}
});

test('default cmux transport uses argv and safely rejects malformed JSON',()=>{
  const root=realpathSync(mkdtempSync(join(tmpdir(),'agentdeck-transport-')));
  try {
    const fake=join(root,'cmux'); const output=join(root,'args.json');
    writeFileSync(fake,`#!${process.execPath}\nrequire('node:fs').writeFileSync(${JSON.stringify(output)},JSON.stringify(process.argv.slice(2))); process.stdout.write('not-json-secret')`,{mode:0o700});
    const cmux=new Cmux(fake);
    assert.throws(()=>cmux.create(randomUUID(),"/tmp/a'b",'echo literal'),{code:'CMUX_PROTOCOL'});
    const args=JSON.parse(readFileSync(output,'utf8'));
    assert.equal(args[args.indexOf('--cwd')+1],"/tmp/a'b");
  } finally {rmSync(root,{recursive:true});}
});

test('a prompt removed before execution does not launch the agent',()=>{
  const root=realpathSync(mkdtempSync(join(tmpdir(),'agentdeck-missing-prompt-')));
  try {
    const result=spawnSync('/bin/sh',['-c',candidateCommand(root,'account-a','/bin/echo',{cwd:root,promptFile:join(root,'missing.txt')})],{encoding:'utf8'});
    assert.notEqual(result.status,0);
    assert.equal(result.stdout,'');
  } finally {rmSync(root,{recursive:true});}
});

test('unknown reservation can be released only with an explicit manual assertion',()=>{
  const f=fixture();
  try {
    const id=randomUUID();
    f.store.reserve(id,'account-a','/tmp/a'); f.store.state(id,'unknown');
    const cli=new URL('../../src/cli/index.ts',import.meta.url).pathname;
    const refused=spawnSync(process.execPath,[cli,'resolve-unknown',id,'--data-dir',f.root],{encoding:'utf8'});
    assert.equal(refused.status,1);
    assert.equal(f.store.session(id).state,'unknown');
    const confirmed=spawnSync(process.execPath,[cli,'resolve-unknown',id,'--confirmed-closed','--data-dir',f.root],{encoding:'utf8'});
    assert.equal(confirmed.status,0,confirmed.stderr);
    assert.equal(JSON.parse(confirmed.stdout).verification,'USER_CONFIRMED_CLOSED');
    assert.equal(f.store.session(id).state,'closed');
  } finally {f.dispose();}
});

test('CLI help and private init run using native TypeScript on Node',()=>{
  const root=realpathSync(mkdtempSync(join(tmpdir(),'agentdeck-cli-')));
  try {
    const cli=new URL('../../src/cli/index.ts',import.meta.url).pathname;
    const help=spawnSync(process.execPath,[cli,'--help'],{encoding:'utf8'});
    assert.equal(help.status,0); assert.match(help.stdout,/start <alias>/);
    const init=spawnSync(process.execPath,[cli,'init','--data-dir',root],{encoding:'utf8'});
    assert.equal(init.status,0,init.stderr);
    const profiles=spawnSync(process.execPath,[cli,'profiles','--data-dir',root],{encoding:'utf8'});
    assert.deepEqual(JSON.parse(profiles.stdout).map((p:{id:string})=>p.id),['account-a','account-b']);
    const bad=spawnSync(process.execPath,[cli,'profile-add','../escape','--data-dir',root],{encoding:'utf8'});
    assert.equal(bad.status,1);
  } finally {rmSync(root,{recursive:true});}
});
