type PermissionMap = Record<string, unknown>;

// These spellings already exist in saved profiles, SQL policies, and navigation.
const MODULE_ALIASES: Record<string, string> = {
  boq_budget: 'boqbudget',
  cost_allocation: 'costallocation',
};
const SETTINGS_NAV_MODULES = new Set(['website-admin', 'departments', 'bot-users', 'accounting_periods']);
const UNSAFE_KEYS = new Set(['__proto__', 'prototype', 'constructor']);

function permissionObject(value: unknown): PermissionMap | null {
  if (Array.isArray(value)) {
    return Object.fromEntries(value
      .filter((action): action is string => typeof action === 'string' && !UNSAFE_KEYS.has(action))
      .map(action => [action, true]));
  }
  if (!value || typeof value !== 'object') return null;
  return Object.fromEntries(Object.entries(value).filter(([key]) => !UNSAFE_KEYS.has(key)));
}

/** Preserve extensions while converting the legacy array format and known aliases. */
export function normalizeProfilePermissions(value: unknown, defaults: PermissionMap = {}): Record<string, any> {
  const source = permissionObject(value) || {};
  const normalized: Record<string, any> = {};
  for (const [key, entry] of Object.entries(source)) {
    normalized[key] = permissionObject(entry) ?? entry;
  }
  for (const [alias, canonical] of Object.entries(MODULE_ALIASES)) {
    const legacy = permissionObject(source[alias]);
    const current = permissionObject(source[canonical]);
    if (legacy || current) normalized[canonical] = { ...legacy, ...current };
    delete normalized[alias];
  }
  const result: Record<string, any> = { ...normalized };
  for (const [key, entry] of Object.entries(defaults)) {
    if (UNSAFE_KEYS.has(key)) continue;
    const base = permissionObject(entry);
    const current = permissionObject(normalized[key]);
    result[key] = base ? { ...base, ...current } : (normalized[key] ?? entry);
  }
  return result;
}

/** Shared by navigation and route guards; grants are still enforced by RLS/server APIs. */
export function hasModulePermission(value: unknown, module: string, action: string): boolean {
  if (UNSAFE_KEYS.has(module) || UNSAFE_KEYS.has(action)) return false;
  const source = value && typeof value === 'object' && !Array.isArray(value) ? value as PermissionMap : {};
  const canonical = SETTINGS_NAV_MODULES.has(module) ? 'settings' : (MODULE_ALIASES[module] || module);
  const alias = Object.keys(MODULE_ALIASES).find(key => MODULE_ALIASES[key] === canonical);
  const entry = { ...(alias ? permissionObject(source[alias]) : null), ...permissionObject(source[canonical]) };
  return entry[action] === true;
}

export function isActivePlatformAdmin(profile: { role?: unknown; is_admin?: unknown; is_active?: unknown } | null | undefined): boolean {
  return Boolean(profile && profile.is_active !== false &&
    (profile.is_admin === true || profile.role === 'admin' || profile.role === 'super_admin'));
}
