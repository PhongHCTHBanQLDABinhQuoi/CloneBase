import {spawn} from 'node:child_process';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import crypto from 'node:crypto';
const REPO=process.argv[2], DEPS=process.argv[3], suites=process.argv.slice(4);
const data=fs.mkdtempSync(path.join(os.tmpdir(),'gate-tables-'));
const pw=p=>p+crypto.randomBytes(6).toString('hex')+'9Z';
const [a,d,t]=[pw('Ad@'),pw('Df@'),pw('Kt@')];
const N=8391,R=8392, secret=crypto.randomBytes(16).toString('hex');
const env={...process.env,NODE_PATH:DEPS,PORT:String(N),HOST:'127.0.0.1',DATA_DIR:data,DISABLE_JOBS:'true',MAIL_TRANSPORT:'file',STRICT_MODULES:'1',SEED_DEMO:'true',ADMIN_PASSWORD:a,DEFAULT_PASSWORD:d,INTERNAL_EVENT_SECRET:secret};
const log=n=>fs.openSync(path.join(data,n),'w');
const kids=[];
const start=(cmd,args,o,n)=>{const f=log(n);const c=spawn(cmd,args,{...o,stdio:['ignore',f,f]});kids.push(c);return c;};
const wait=async(u,n)=>{for(let i=0;i<300;i++){try{const r=await fetch(u);if(r.status===200)return;}catch{}await new Promise(r=>setTimeout(r,300));}console.log(fs.readFileSync(path.join(data,n),'utf8').slice(-3000));throw new Error('not ready '+u);};
let code=1;
try{
 start(process.execPath,[path.join(REPO,'server/index.js')],{cwd:REPO,env},'node.log');
 await wait(`http://127.0.0.1:${N}/api/meta`,'node.log');
 const db=path.join(data,'app.db');
 start(path.join(REPO,'platform-rust/target/debug/platform-web.exe'),[],{cwd:path.join(REPO,'platform-rust'),env:{...process.env,DATABASE_URL:'sqlite://'+db.replaceAll('\\','/'),BIND_ADDR:'127.0.0.1:'+R,NODE_UPSTREAM:`http://127.0.0.1:${N}`,PORTED_MODULES:'tables',UPLOAD_DIR:path.join(data,'uploads'),INTERNAL_EVENT_SECRET:secret,REDIS_URL:''}},'rust.log');
 await wait(`http://127.0.0.1:${R}/api/meta`,'rust.log');
 const run=spawn(process.execPath,[path.join(REPO,'tests/contract/run.mjs'),'--base',`http://127.0.0.1:${R}`,'--db',db,...suites],{cwd:REPO,stdio:'inherit',env:{...process.env,NODE_PATH:DEPS,QTDH_ADMIN_PW:a,QTDH_DEFAULT_PW:d,QTDH_TEST_PW:t}});
 code=await new Promise(r=>run.on('close',r));
 const rl=fs.readFileSync(path.join(data,'rust.log'),'utf8');
 console.log('rust log ERROR/panic lines:',rl.split('\n').filter(l=>/ERROR|panic/.test(l)).slice(0,10));
 console.log('tables mounted:',rl.includes('phân hệ \'tables\' BẬT'), 'data dir', data);
}finally{kids.forEach(k=>k.kill());}
process.exit(code);
