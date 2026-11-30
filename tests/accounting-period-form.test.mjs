import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

test('real period form pins its company, requires confirmation and ignores an old-company response',async()=>{
 let company='TEST-A',resolve;
 const writes=[],states=[[],'2026-01-01','2026-01-31','TEST reviewed period',true,true,false,''],refs=[];
 let index=0,refIndex=0;
 const jsx=(type,props)=>({type,props});
 const react={useState:initial=>{const i=index++;if(!(i in states))states[i]=initial;return[states[i],v=>states[i]=typeof v==='function'?v(states[i]):v];},useRef:initial=>{const i=refIndex++;return refs[i]??(refs[i]={current:initial});},useEffect(){}};
 const code=ts.transpileModule(readFileSync(new URL('../app/settings/accounting-periods/page.tsx',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2022}}).outputText;
 const imports={react,'react/jsx-runtime':{jsx,jsxs:jsx},'@/lib/CompanyContext':{useCompany:()=>({activeCompanyId:company,activeCompany:{name:company}})},'@/lib/PermissionsContext':{usePermissions:()=>({profile:{role:'super_admin',is_active:true}})},'@/lib/profile-permissions':{isActivePlatformAdmin:p=>p?.role==='super_admin'},'@/lib/supabase':{supabase:{rpc:async(name,args)=>{writes.push({name,args});return new Promise(done=>{resolve=done;});}}}};
 const exports={};vm.runInThisContext(`(function(exports,require){${code}\n})`)(exports,n=>{assert(Object.hasOwn(imports,n),n);return imports[n]});
 const render=()=>{index=0;refIndex=0;return exports.default();};
 const find=(node,type)=>{if(!node||typeof node!=='object')return; if(node.type===type)return node;for(const item of [node.props?.children].flat(Infinity)){const found=find(item,type);if(found)return found;}};
 let form=find(render(),'form');
 states[5]=false;form=find(render(),'form');await form.props.onSubmit({preventDefault(){}});assert.equal(writes.length,0);
 states[5]=true;form=find(render(),'form');const pending=form.props.onSubmit({preventDefault(){}});
 assert.equal(writes[0].name,'set_accounting_period');assert.equal(writes[0].args.p_company_id,'TEST-A');
 company='TEST-B';render();resolve({error:null});await pending;
 assert.equal(states[7],'','a response from the previous company must not update the new company UI');
});
