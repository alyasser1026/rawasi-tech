"use client";
import Link from 'next/link';
import {usePermissions} from '@/lib/PermissionsContext';
import {isActivePlatformAdmin} from '@/lib/profile-permissions';

/** One company-specific editor replaces the former global permission matrix. */
export default function PermissionsMatrix(){
 const {profile}=usePermissions();
 return <section dir="rtl" style={{background:'var(--surface-card)',boxShadow:'var(--shadow-ambient)',borderRadius:20,padding:'var(--space-card)',color:'var(--text-primary)'}}>
  <h2>صلاحيات المستخدمين حسب الشركة</h2>
  <p>كل شركة لها صلاحيات مستقلة. اختر المستخدم من شاشة الفريق، ثم الشركة المرتبطة به، وحدد صلاحياته داخلها.</p>
  {isActivePlatformAdmin(profile)?<Link href="/team" style={{display:'inline-flex',alignItems:'center',minHeight:44,padding:'8px 16px',borderRadius:12,background:'var(--surface-subcard)',color:'var(--text-primary)'}}>إدارة صلاحيات الشركات</Link>:<p>تعديل الصلاحيات متاح لمدير النظام.</p>}
 </section>;
}
