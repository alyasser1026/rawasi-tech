import { createHmac } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

export function extractRequestIp(req: Request): string {
  return (req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || req.headers.get('x-real-ip')?.trim() || req.headers.get('cf-connecting-ip')?.trim() || 'unknown').slice(0,64);
}

/** Every instance consumes the same atomic database counter; no memory fallback. */
export async function checkIpRateLimit(req: Request, bucket: string, maxRequests: number, windowMs=60_000): Promise<{allowed:boolean;ip:string;remaining:number;retryAfter:number}> {
  const ip=extractRequestIp(req);
  const url=process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key=process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error('خدمة حماية الطلبات غير متاحة مؤقتًا.');
  const subject=createHmac('sha256',process.env.RATE_LIMIT_HASH_SECRET || key).update(ip).digest('hex');
  const controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(),3000);
  try {
    const client=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});
    const {data,error}=await client.rpc('consume_api_rate_limit',{p_bucket:bucket,p_subject_hash:subject,p_limit:maxRequests,p_window_ms:windowMs}).abortSignal(controller.signal);
    if(error || typeof data?.allowed!=='boolean' || !Number.isInteger(data?.remaining)) throw new Error('Rate counter unavailable');
    return {allowed:data.allowed,ip,remaining:data.remaining,retryAfter:Number(data.retryAfter)||0};
  } catch { throw new Error('خدمة حماية الطلبات غير متاحة مؤقتًا.'); }
  finally { clearTimeout(timer); }
}
