import { getActiveCompanyId, supabase } from './supabase';
import { isActivePlatformAdmin } from './profile-permissions';

export async function companyScopedProfile<T extends {permissions?:unknown;role?:unknown;is_admin?:unknown;is_active?:unknown}>(profile:T) {
  if (isActivePlatformAdmin(profile)) return profile;
  const {data,error}=await supabase.rpc('get_my_company_permissions');
  if(error || !data || (getActiveCompanyId() && data.company_id!==getActiveCompanyId())) return {...profile,permissions:{},permission_company_id:getActiveCompanyId()};
  return {...profile,permissions:data.permissions || {},permission_company_id:data.company_id};
}
export const companyProfileCacheKey=(userId:string)=>`phi_cached_profile_${userId}_${getActiveCompanyId() || 'default'}`;
