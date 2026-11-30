"use client";
import {useEffect,useState,useRef} from 'react';
import {supabase} from '@/lib/supabase';
import {useCompany} from '@/lib/CompanyContext';
import {usePermissions} from '@/lib/PermissionsContext';
import {isActivePlatformAdmin} from '@/lib/profile-permissions';

type Period={id:string;starts_on:string;ends_on:string;status:string;reason:string};
export default function AccountingPeriods(){
 const {activeCompanyId,activeCompany}=useCompany();
 const {profile}=usePermissions();
 const [rows,setRows]=useState<Period[]>([]),[starts,setStarts]=useState(''),[ends,setEnds]=useState(''),[reason,setReason]=useState('');
 const [closed,setClosed]=useState(true),[ack,setAck]=useState(false),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
 const currentCompany=useRef(activeCompanyId);currentCompany.current=activeCompanyId;
 const admin=isActivePlatformAdmin(profile);
 async function load(){
  if(!activeCompanyId)return;
  const requestedCompany=activeCompanyId;
  const {data,error}=await supabase.from('accounting_periods').select('id,starts_on,ends_on,status,reason').eq('company_id',activeCompanyId).order('starts_on',{ascending:false});
  if(currentCompany.current!==requestedCompany)return;
  if(error){setMessage('تعذر تحميل الفترات؛ راجع صلاحيتك أو تثبيت تحديث قاعدة البيانات.');setRows([]);}else setRows(data||[]);
 }
 useEffect(()=>{setRows([]);setAck(false);setMessage('');void load();},[activeCompanyId]);
 async function submit(event:React.FormEvent){
  event.preventDefault();if(!admin||busy||!ack||!activeCompanyId||reason.trim().length<5||!starts||!ends||starts>ends)return;
  const company=activeCompanyId;setBusy(true);setMessage('');
  try{
   const {error}=await supabase.rpc('set_accounting_period',{p_company_id:company,p_starts_on:starts,p_ends_on:ends,p_closed:closed,p_reason:reason.trim()});
   if(error)throw error;
   if(company===currentCompany.current){setAck(false);setReason('');setMessage(closed?'تم إقفال الفترة.':'تمت إعادة فتح الفترة وتسجيل السبب.');await load();}
  }catch{if(company===currentCompany.current)setMessage('تعذرت العملية؛ راجع صلاحيتك وسبب العملية وتداخل تواريخ الفترات.');}finally{setBusy(false);}
 }
 const input={minHeight:44,padding:'10px',border:0,borderRadius:12,background:'var(--surface-sunken)',color:'var(--text-primary)',width:'100%'};
 return <main lang="ar" dir="rtl" style={{padding:'var(--space-gutter)',color:'var(--text-primary)'}}>
  <h1>الفترات المحاسبية — {activeCompany?.name}</h1>
  <p>الإقفال يدوي للشركة الحالية فقط. أي تاريخ خارج الفترات المقفلة يظل مفتوحًا. راجع القيود والتسويات قبل الإقفال؛ إعادة الفتح تتطلب سببًا وتسجَّل للمراجعة.</p>
  {message&&<p role="status">{message}</p>}
  {admin&&<form onSubmit={submit} style={{background:'var(--surface-card)',boxShadow:'var(--shadow-ambient)',padding:'var(--space-card)',borderRadius:20,display:'grid',gap:16,maxWidth:720}}>
   <label>بداية الفترة<input type="date" disabled={busy} required value={starts} onChange={e=>{setStarts(e.target.value);setAck(false);}} style={input}/></label>
   <label>نهاية الفترة<input type="date" disabled={busy} required value={ends} min={starts} onChange={e=>{setEnds(e.target.value);setAck(false);}} style={input}/></label>
   <label>الإجراء<select disabled={busy} style={input} value={closed?'close':'reopen'} onChange={e=>{setClosed(e.target.value==='close');setAck(false);}}><option value="close">إقفال الفترة</option><option value="reopen">إعادة فتح الفترة</option></select></label>
   <label>سبب العملية<textarea disabled={busy} style={input} required minLength={5} maxLength={1000} value={reason} onChange={e=>setReason(e.target.value)}/></label>
   <label><input type="checkbox" disabled={busy} checked={ack} onChange={e=>setAck(e.target.checked)}/> راجعت التواريخ وأؤكد تنفيذ الإجراء للشركة الحالية.</label>
   <button disabled={busy||!ack||!activeCompanyId} style={input}>{busy?'جاري الحفظ…':closed?'تأكيد إقفال الفترة':'تأكيد إعادة الفتح'}</button>
  </form>}
  <div style={{overflowX:'auto',marginTop:24}}><table style={{width:'100%',fontVariantNumeric:'tabular-nums'}}><thead><tr><th>من</th><th>إلى</th><th>الحالة</th><th>السبب</th><th>مراجعة</th></tr></thead><tbody>{rows.map(row=><tr key={row.id}><td>{row.starts_on}</td><td>{row.ends_on}</td><td>{row.status==='closed'?'مقفلة':'مفتوحة'}</td><td>{row.reason}</td><td><button disabled={busy} style={{...input,width:'auto'}} onClick={()=>{setStarts(row.starts_on);setEnds(row.ends_on);setClosed(row.status!=='closed');setReason('');setAck(false);}}>اختيار الفترة</button></td></tr>)}</tbody></table></div>
 </main>;
}
