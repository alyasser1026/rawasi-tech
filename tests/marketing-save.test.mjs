import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import { emptyMarketingDraft, restoreMarketingDraft, acknowledgeDraft, marketingDraftKey } from '../lib/marketing/workspace-draft.ts';
import * as guide from '../lib/marketing/production-guide.ts';

function load(file, imports={}, globals={}) {
  const code=ts.transpileModule(readFileSync(new URL(file,import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText;
  const exports={};vm.runInNewContext(`(function(exports,require){${code}\n})`,{console,Headers,Response,AbortController,setTimeout,clearTimeout,...globals})(exports,name=>{assert.ok(name in imports,name);return imports[name];});return exports;
}
const session=async()=>({data:{session:{access_token:'synthetic-session'}}});

test('department tab selection is reflected in the URL without navigation or resetting Next history state',()=>{
  const source=readFileSync(new URL('../app/website-admin/page.tsx',import.meta.url),'utf8');const ast=ts.createSourceFile('admin.tsx',source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);let callback;
  const find=n=>{if(ts.isJsxAttribute(n)&&n.name.getText(ast)==='onClick'&&n.getText(ast).includes('url.searchParams.set'))callback=n.initializer.expression.getText(ast);ts.forEachChild(n,find);};find(ast);assert.ok(callback);
  let selected,replaced;const history={state:{nextRouter:'TEST preserved'},replaceState:(state,_,url)=>{replaced={state,url};}};
  vm.runInNewContext(`(${callback})()`,{URL,window:{location:{href:'https://example.invalid/website-admin?other=keep'},history},setTab:value=>{selected=value;},t:{id:'marketing'}});
  assert.equal(selected,'marketing');assert.equal(replaced.state,history.state);assert.equal(replaced.url.searchParams.get('tab'),'marketing');assert.equal(replaced.url.searchParams.get('other'),'keep');
});

test('save waits for server confirmation, reports expired sessions and malformed responses, and never retries a failed write',async()=>{
  let calls=0, fail=false, malformed=false;
  const {marketingRequest}=load('../lib/marketing/client-request.ts',{}, {fetch:async(_,init)=>{calls++;assert.equal(init.headers.get('authorization'),'Bearer synthetic-session');const body=JSON.parse(init.body);return malformed?new Response('not-json'):Response.json(fail?{error:'TEST rejected'}:{project:{id:body.id,script_text:body.script_text}},{status:fail?500:200});}});
  const init={method:'PATCH',body:JSON.stringify({id:'project-a',script_text:'TEST script'})};
  assert.equal((await marketingRequest('/save',init,session)).project.script_text,'TEST script');
  fail=true;await assert.rejects(marketingRequest('/save',init,session),/TEST rejected/);assert.equal(calls,2);
  await assert.rejects(marketingRequest('/save',init,async()=>({data:{session:null}})),/جلسة/);assert.equal(calls,2);
  fail=false;malformed=true;await assert.rejects(marketingRequest('/save',init,session),/تأكيد/);
});

test('a stalled auth refresh times out without a late POST when auth eventually resolves',async()=>{
  let resolve, writes=0;
  const {marketingRequest}=load('../lib/marketing/client-request.ts',{}, {fetch:async()=>{writes++;return Response.json({project:{id:'a'}});}});
  await assert.rejects(marketingRequest('/save',{method:'POST'},()=>new Promise(done=>{resolve=done;}),15),/الوقت المحدد/);
  resolve(await session());await new Promise(done=>setImmediate(done));assert.equal(writes,0);
});

test('drafts survive reconstruction, use separate user and company keys, reject malformed storage, and preserve concurrent edits on acknowledgement',()=>{
  const value=emptyMarketingDraft();value.section='studio';value.newProj.title='TEST unfinished project';value.projectEdits.a={script_text:'TEST latest',voiceover_text:'TEST narration',created_by:'must not persist'};
  const restored=restoreMarketingDraft(JSON.stringify({version:1,value}));
  assert.equal(restored.newProj.title,value.newProj.title);assert.equal(restored.projectEdits.a.created_by,undefined);
  assert.notEqual(marketingDraftKey('u1','c1'),marketingDraftKey('u1','c2'));assert.notEqual(marketingDraftKey('u1','c1'),marketingDraftKey('u2','c1'));assert.equal(marketingDraftKey(undefined,'c1'),null);
  assert.equal(restoreMarketingDraft('{bad').section,'campaigns');
  assert.deepEqual(acknowledgeDraft(restored.projectEdits,'a',{script_text:'TEST older',voiceover_text:'TEST narration'}),{a:{script_text:'TEST latest'}});
  assert.deepEqual(acknowledgeDraft({a:{script_text:'saved'}},'a',{script_text:'saved'}),{});
});

function hooks() {
  let cursor=0, dirty=false;const slots=[],effects=[];
  const same=(a,b)=>a&&b&&a.length===b.length&&a.every((v,i)=>Object.is(v,b[i]));
  const react={createContext:value=>({Provider:'provider',value}),useContext:ctx=>ctx.value,useState(initial){const i=cursor++;if(!slots[i])slots[i]={value:typeof initial==='function'?initial():initial};return[slots[i].value,v=>{const next=typeof v==='function'?v(slots[i].value):v;if(!Object.is(next,slots[i].value)){dirty=true;slots[i].value=next;}}];},useRef(initial){const i=cursor++;return slots[i]??(slots[i]={current:initial});},useMemo(fn,deps){const i=cursor++;if(!slots[i]||!same(slots[i].deps,deps))slots[i]={deps,value:fn()};return slots[i].value;},useCallback(fn,deps){return react.useMemo(()=>fn,deps);},useEffect(fn,deps){const i=cursor++;if(!slots[i]||!same(slots[i].deps,deps)){effects.push(()=>{slots[i]?.cleanup?.();slots[i]={deps,cleanup:fn()};});}}};react.default=react;
  return {react,render(fn){cursor=0;dirty=false;return fn();},flush(){while(effects.length)effects.shift()();},get dirty(){return dirty;},unmount(){slots.forEach(s=>s?.cleanup?.());}};
}

test('real draft hook restores after remount and flushes background changes without crossing scope or overwriting an unread draft',()=>{
  const storage=new Map(),window=new EventTarget(),document=Object.assign(new EventTarget(),{visibilityState:'visible'});
  const sessionStorage={getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v)};
  const pure={emptyMarketingDraft,restoreMarketingDraft};let key=marketingDraftKey('u1','c1'),h=hooks();
  const module=()=>load('../lib/marketing/use-workspace-draft.ts',{react:h.react,'./workspace-draft':pure},{sessionStorage,window,document});
  let hook=module(),value;
  const render=()=>{for(let n=0;n<10;n++){value=h.render(()=>hook.useWorkspaceDraft(key));h.flush();if(!h.dirty)break;}};
  render();value.setField('newProj',p=>({...p,title:'TEST typed on mobile'}));render();document.visibilityState='hidden';document.dispatchEvent(new Event('visibilitychange'));h.unmount();
  h=hooks();hook=module();render();assert.equal(value.value.newProj.title,'TEST typed on mobile');
  key=marketingDraftKey('u1','c2');render();assert.equal(value.value.newProj.title,'');
  key=marketingDraftKey('u1','c1');render();assert.equal(value.value.newProj.title,'TEST typed on mobile');h.unmount();
});

test('real CompanyProvider revalidates the same signed-in user without toggling the form-unmount loading flag; a different user still blocks',async()=>{
  const h=hooks(),storage=new Map();let user='user-a',company='company-a',hold=false,resolveRpc;
  const supabase={auth:{getSession:async()=>({data:{session:{user:{id:user}}}}),onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}})},rpc:async()=>hold?new Promise(done=>{resolveRpc=done;}):({data:[{id:company,is_user_default:true,currency:'SAR'}]})};
  const mod=load('../lib/CompanyContext.tsx',{react:h.react,'react/jsx-runtime':{jsx:(type,props)=>({type,props}),jsxs:(type,props)=>({type,props})},'./supabase':{ACTIVE_COMPANY_STORAGE_KEY:'selected',getActiveCompanyId:()=>company,setActiveCompanyId:id=>{company=id;},supabase},'./currency':{currencyCode:()=> 'SAR',setActiveCurrency(){}},'@/components/QueryProvider':{sharedQueryClient:{}},'./company-cache':{COMPANY_CHANGED_EVENT:'company-changed',clearCompanyScopedClientCaches:async()=>{}}},{localStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)},navigator:{onLine:true},window:{location:{reload(){throw Error('unexpected reload');}}}});
  let view=h.render(()=>mod.CompanyProvider({children:'unsaved form'}));await view.props.value.refreshCompanies();view=h.render(()=>mod.CompanyProvider({children:'unsaved form'}));assert.equal(view.props.value.isLoading,false);
  const refresh=view.props.value.refreshCompanies();view=h.render(()=>mod.CompanyProvider({children:'unsaved form'}));assert.equal(view.props.value.isLoading,false);await refresh;view=h.render(()=>mod.CompanyProvider({children:'unsaved form'}));assert.equal(view.props.value.isLoading,false);
  user='user-b';hold=true;const switched=view.props.value.refreshCompanies();await new Promise(done=>setImmediate(done));view=h.render(()=>mod.CompanyProvider({children:'unsaved form'}));assert.equal(view.props.value.isLoading,true);resolveRpc({data:[{id:company,is_user_default:true,currency:'SAR'}]});await switched;
});

test('real project save button submits edited text once, keeps newer typing during the request, and selecting a project does not reload the list',async()=>{
  const h=hooks(),writes=[],messages=[],creates=[];let stored=emptyMarketingDraft(),resolveSave,getLists=0,createAllowed=false;
  stored.section='studio';stored.selectedCampaignId='campaign-a';stored.selectedProjectId='project-a';stored.studioSubTab='script';
  const project={...stored.newProj,id:'project-a',campaign_id:'campaign-a',code:'TEST-VID',active_skills:[],script_text:'server text',voiceover_text:'',gates_state:{},acceptance_checklist:{}};
  const fetch=async(url,init={})=>{
    if(init.method==='POST'){creates.push(JSON.parse(init.body));return Response.json(createAllowed?{project:{...project,id:'project-new',title:creates.at(-1).title}}:{error:'TEST creation rejected'},{status:createAllowed?201:500});}
    if(init.method==='PATCH'){writes.push(JSON.parse(init.body));return new Promise(done=>{resolveSave=body=>done(Response.json(body));});}
    if(url==='/api/marketing/projects'){getLists++;return Response.json({projects:[project]});}
    if(url==='/api/marketing/campaigns')return Response.json({campaigns:[{id:'campaign-a',name:'TEST campaign',status:'active',planned_budget:0}]});
    if(url==='/api/marketing/identity')return Response.json({assets:[]});
    return Response.json({scenes:[],runs:[]});
  };
  const request=load('../lib/marketing/client-request.ts',{}, {fetch});
  const jsx=(type,props)=>({type,props});
  const component=load('../app/website-admin/marketing/MarketingStudioWorkspace.tsx',{react:h.react,'react/jsx-runtime':{jsx,jsxs:jsx},'react-hot-toast':{success:t=>messages.push(t),error:t=>messages.push(t)},'@/components/authGuard':{useAuth:()=>({user:{id:'user-a'}})},'@/lib/CompanyContext':{useOptionalCompany:()=>({activeCompanyId:'company-a'})},'@/lib/marketing/workspace-draft':{marketingDraftKey,acknowledgeDraft},'@/lib/marketing/use-workspace-draft':{useWorkspaceDraft:()=>({ready:true,storageError:false,value:stored,setField:(field,update)=>{stored={...stored,[field]:typeof update==='function'?update(stored[field]):update};}})},'@/lib/marketing/client-request':request,'./marketing-studio.css':{},'next/link':'a','lucide-react':new Proxy({},{get:(_,name)=>String(name)}),'@/lib/supabase':{supabase:{auth:{getSession:session}}},'@/lib/marketing/production-guide':guide},{fetch,setTimeout:()=>0});
  const render=()=>h.render(()=>component.default({}));
  const all=(node,predicate)=>{if(!node||typeof node!=='object')return[];return[...(predicate(node)?[node]:[]),...[node.props?.children].flat(Infinity).flatMap(n=>all(n,predicate))];};
  const text=n=>typeof n==='string'?n:[n?.props?.children].flat(Infinity).map(x=>typeof x==='string'?x:typeof x==='object'?text(x):'').join('');
  let view=render();h.flush();await new Promise(done=>setImmediate(done));view=render();h.flush();await new Promise(done=>setImmediate(done));view=render();
  let textarea=all(view,n=>n.type==='textarea'&&n.props.rows===10)[0];assert.equal(textarea.props.value,'server text');textarea.props.onChange({target:{value:'submitted text'}});view=render();
  let button=all(view,n=>n.type==='button'&&text(n).includes('حفظ الاسكربت'))[0];const pending=button.props.onClick();button.props.onClick();await new Promise(done=>setImmediate(done));assert.equal(writes.length,1);assert.equal(writes[0].script_text,'submitted text');
  view=render();textarea=all(view,n=>n.type==='textarea'&&n.props.rows===10)[0];textarea.props.onChange({target:{value:'typed while saving'}});render();resolveSave({project:{...project,script_text:'submitted text'}});await pending;await new Promise(done=>setImmediate(done));view=render();
  assert.equal(all(view,n=>n.type==='textarea'&&n.props.rows===10)[0].props.value,'typed while saving');assert.equal(stored.projectEdits['project-a'].script_text,'typed while saving');assert.ok(messages.some(t=>t==='تم حفظ المشروع'));
  const before=getLists;stored={...stored,selectedProjectId:'different-selection'};render();h.flush();await new Promise(done=>setImmediate(done));assert.equal(getLists,before);
  stored={...stored,showNewProject:true,newProj:{...stored.newProj,title:'TEST new video'}};view=render();button=all(view,n=>n.type==='button'&&text(n).includes('إنشاء المشروع وفتح'))[0];button.props.onClick();await new Promise(done=>setImmediate(done));view=render();assert.equal(stored.newProj.title,'TEST new video');assert.equal(stored.showNewProject,true);assert.ok(messages.includes('TEST creation rejected'));assert.equal(creates[0].campaign_id,'campaign-a');
  createAllowed=true;button=all(view,n=>n.type==='button'&&text(n).includes('إنشاء المشروع وفتح'))[0];button.props.onClick();await new Promise(done=>setImmediate(done));render();assert.equal(stored.newProj.title,'');assert.equal(stored.showNewProject,false);assert.equal(stored.selectedProjectId,'project-new');
});
