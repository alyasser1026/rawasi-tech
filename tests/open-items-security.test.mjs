import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {execFileSync,spawnSync} from 'node:child_process';
import vm from 'node:vm';
import ts from 'typescript';
const read=p=>readFileSync(new URL(p,import.meta.url),'utf8');
function load(p,imports={},env={}){const code=ts.transpileModule(read(p),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;const exports={};vm.runInNewContext(`(function(exports,require){${code}\n})`,{process:{env},setTimeout,clearTimeout,AbortController,URL})(exports,n=>{assert(Object.hasOwn(imports,n),n);return imports[n]});return exports;}

test('different server instances use the same opaque rate counter and never silently allow an unavailable store',async()=>{
 const calls=[],state={hits:0};
 const crypto=await import('node:crypto');
 const createClient=()=>({rpc(name,args){assert.equal(name,'consume_api_rate_limit');calls.push(args);return {abortSignal:async()=>({data:{allowed:++state.hits<=1,remaining:0,retryAfter:60},error:null})};}});
 const imports={'node:crypto':crypto,'@supabase/supabase-js':{createClient}};
 const env={SUPABASE_URL:'https://example.invalid',SUPABASE_SECRET_KEY:'synthetic-private-key'};
 const a=load('../lib/api-rate-limit.ts',imports,env),b=load('../lib/api-rate-limit.ts',imports,env);
 const req=new Request('https://example.invalid',{headers:{'x-forwarded-for':'203.0.113.77'}});
 assert.equal((await a.checkIpRateLimit(req,'chat',1)).allowed,true);assert.equal((await b.checkIpRateLimit(req,'chat',1)).allowed,false);
 assert.equal(calls[0].p_subject_hash,calls[1].p_subject_hash);assert.match(calls[0].p_subject_hash,/^[a-f0-9]{64}$/);assert(!JSON.stringify(calls).includes('203.0.113.77'));
 await assert.rejects(load('../lib/api-rate-limit.ts',imports).checkIpRateLimit(req,'chat',1));
 const broken=load('../lib/api-rate-limit.ts',{'node:crypto':crypto,'@supabase/supabase-js':{createClient:()=>({rpc:()=>({abortSignal:async()=>({error:{message:'private database failure'}})})})}},env);
 await assert.rejects(broken.checkIpRateLimit(req,'chat',1),e=>!e.message.includes('private database'));
});

test('company profile uses only the current membership and fails closed on mismatched company or lookup errors',async()=>{
 let data={company_id:'company-A',permissions:{projects:{view:true}}},error=null;
 const mod=load('../lib/company-permission-client.ts',{'./supabase':{getActiveCompanyId:()=> 'company-A',supabase:{rpc:async()=>({data,error})}},'./profile-permissions':load('../lib/profile-permissions.ts')});
 const global={role:'staff',permissions:{journal:{post:true}}};
 const result=await mod.companyScopedProfile(global);assert.equal(result.permissions.projects.view,true);assert.equal(result.permissions.journal,undefined);
 data={company_id:'company-B',permissions:{journal:{post:true}}};assert.deepEqual(Object.keys((await mod.companyScopedProfile(global)).permissions),[]);
 error={message:'offline'};assert.deepEqual(Object.keys((await mod.companyScopedProfile(global)).permissions),[]);
 assert((await mod.companyScopedProfile({role:'super_admin',is_active:true})).role==='super_admin');
 assert.match(mod.companyProfileCacheKey('user'),/company-A$/);
});

test('production email callbacks cannot point to localhost when public URL configuration is missing',()=>{
 const auth=load('../lib/auth-feedback.ts');
 for(const origin of ['http://localhost:3000','http://127.0.0.1:3000','http://[::1]:3000']){
  assert.equal(auth.resolvePublicAuthOrigin(origin,undefined,true),'https://www.phi-tech.org');
  assert.equal(auth.getAuthEmailRedirectTo(auth.resolvePublicAuthOrigin(origin,undefined,true)).startsWith('https://www.phi-tech.org/login'),true);
 }
 assert.equal(auth.resolvePublicAuthOrigin('http://localhost:3000',undefined,false),'http://localhost:3000');
});

test('security policy protects framing and scripts without disabling same-origin printing, uploads or realtime',()=>{
 const {securityHeaders}=load('../lib/security-headers.ts');
 const headers=Object.fromEntries(securityHeaders(true).map(h=>[h.key,h.value]));
 assert.equal(headers['X-Content-Type-Options'],'nosniff');assert.equal(headers['X-Frame-Options'],'SAMEORIGIN');
 assert.match(headers['Content-Security-Policy'],/object-src 'none'/);assert.match(headers['Content-Security-Policy'],/frame-ancestors 'self'/);
 assert.match(headers['Content-Security-Policy'],/wss:\/\/\*\.supabase.co/);assert(!headers['Content-Security-Policy'].includes('unsafe-eval'));
 assert.match(headers['Content-Security-Policy'],/media-src 'self' blob:/);assert.match(headers['Permissions-Policy'],/geolocation=\(self\)/);
 assert(headers['Strict-Transport-Security']);assert(!securityHeaders(false).some(h=>h.key==='Strict-Transport-Security'));
});

test('CI credential gate rejects a tracked private environment file without printing its contents',()=>{
 const dir=mkdtempSync(path.join(tmpdir(),'phi-ci-guard-'));
 try{
  execFileSync('git',['init','-q'],{cwd:dir});writeFileSync(path.join(dir,'.env.local'),'TEST_PRIVATE_VALUE=do-not-print-this-value');
  execFileSync('git',['add','--force','.env.local'],{cwd:dir});
  const result=spawnSync(process.execPath,[new URL('../scripts/check-repository-security.mjs',import.meta.url).pathname.replace(/^\/([A-Za-z]:)/,'$1')],{cwd:dir,encoding:'utf8'});
  assert.equal(result.status,1);assert.match(result.stderr,/tracked environment file/);assert(!result.stderr.includes('do-not-print-this-value'));
 }finally{assert.equal(path.dirname(path.resolve(dir)),path.resolve(tmpdir()));assert(path.basename(dir).startsWith('phi-ci-guard-'));rmSync(dir,{recursive:true,force:true});}
});
