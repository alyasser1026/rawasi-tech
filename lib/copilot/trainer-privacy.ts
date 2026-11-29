/** Server-side privacy boundary shared with the Node 24 trainer bridge. */
export const TRAINER_REDACTION = '[محجوب للخصوصية]';

const DIGITS = '٠١٢٣٤٥٦٧٨٩';
const PERSIAN_DIGITS = '۰۱۲۳۴۵۶۷۸۹';
const PRIVATE_FIELD = /^(?:(?:customer|visitor|client|known)?[_-]?(?:email|phone|mobile|telephone)|(?:customer|visitor|client|known)[_-]?name|password|passwd|secret|token|api[_-]?key|access[_-]?token|authorization)$/i;
const SECRET_ENV = /(?:SECRET|TOKEN|PASSWORD|PASSWD|API_KEY|SERVICE_ROLE_KEY|DATABASE_URL|POSTGRES_URL)/i;
const SENSITIVE_PATTERNS: RegExp[] = [
  /-----BEGIN [^-]*(?:PRIVATE KEY|OPENSSH PRIVATE KEY)-----[\s\S]*?-----END [^-]*PRIVATE KEY-----/g,
  /\b(?:sb_secret_|sk-(?:proj-)?|(?:sk|rk)_(?:live|test)_|xox[baprs]-|gsk_|gh[pousr]_|github_pat_)[a-zA-Z0-9_-]{12,}/g,
  /\bAIza[0-9A-Za-z_-]{20,}/g,
  /\beyJ[a-zA-Z0-9_-]{8,}\.[a-zA-Z0-9_-]+\.[a-zA-Z0-9_-]+/g,
  /\b\d{8,11}:[A-Za-z0-9_-]{25,}/g,
  /(?:postgres(?:ql)?|mongodb(?:\+srv)?):\/\/[^\s"'<>]+/gi,
  /\bBearer\s+[A-Za-z0-9._~+\/-]{8,}/gi,
  /(?:[A-Z][A-Z0-9_]*(?:SECRET(?:_KEY)?|TOKEN|PASSWORD|API_KEY|SERVICE_ROLE_KEY|DATABASE_URL|POSTGRES_URL)|password|passwd|api[_-]?key|secret[_-]?key|private[_-]?key|access[_-]?token|refresh[_-]?token|كلمة\s*(?:السر|المرور)|الباسورد)["']?\s*[:：=]\s*(?:"[^"]*"|'[^']*'|[^\s,;}]+)/gi,
  /[\p{L}\p{N}.!#$%&'*+/=?^_`{|}~-]+@[\p{L}\p{N}](?:[\p{L}\p{N}-]*[\p{L}\p{N}])?(?:\.[\p{L}\p{N}](?:[\p{L}\p{N}-]*[\p{L}\p{N}])?)+/gu,
  // Saudi mobile numbers are also commonly entered without their country/zero prefix.
  /(?<![A-Za-z\p{N}])5(?:[\s().-]*\d){8}(?![A-Za-z\p{N}])/gu,
  // Short verified contact numbers need an explicit contact label in mixed product text.
  /(?<![A-Za-z])(?:رقم(?:ي|ى)?(?:\s*(?:الموبايل|الهاتف|الجوال))?|موبايلي|تليفوني|هاتفي|جوالي|(?:اتصل|كلمني|تواصل)\s*(?:على|علي|معي)?|phone|mobile|tel(?:ephone)?|call(?:\s+me)?(?:\s+at)?|contact(?:\s+me)?(?:\s+at)?)\s*[:：=]?\s*\+?\d(?:[\s().-]*\d){7,14}(?![A-Za-z\p{N}])/giu,
  // Phone-sized sequences, including spaced/international forms; keep embedded SKU digits.
  /(?<![A-Za-z\p{N}])\+?\d(?:[\s().-]*\d){9,14}(?![A-Za-z\p{N}])/gu,
];

const NAME_INTRODUCTION = /(?:اسمي|اسمى|my\s+name\s+is|(?:الاسم|name)\s*[:：=])\s*[:：=]?\s*([\p{L}\p{M}][\p{L}\p{M}'’-]*(?:[ \t]+[\p{L}\p{M}][\p{L}\p{M}'’-]*){0,7})/giu;
const NAME_END_WORD = /^(?:و?(?:رقمي|رقمى|رقم|موبايلي|جوالي|تليفوني|هاتفي|بريدي|ايميلي|عايز|محتاج|عندي|ابحث|بطلب)|and|my|phone|mobile|email|need|want|looking|i)$/iu;

/** Only explicit self-identification/field labels; this is not general name recognition. */
function redactIntroducedName(text: string, replacement: string): string {
  return text.replace(NAME_INTRODUCTION, (full, candidate: string) => {
    const words = [...candidate.matchAll(/[\p{L}\p{M}][\p{L}\p{M}'’-]*/gu)];
    const stop = words.find(word => NAME_END_WORD.test(word[0]));
    if (stop?.index === 0) return full;
    return replacement + (stop ? ' ' + candidate.slice(stop.index) : '');
  });
}

function normalizeForPrivacy(text: string): string {
  return text.normalize('NFKC')
    .replace(/[\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]/g, '')
    .replace(/[٠-٩]/g, d => String(DIGITS.indexOf(d)))
    .replace(/[۰-۹]/g, d => String(PERSIAN_DIGITS.indexOf(d)));
}

export function redactTrainerText(
  input: unknown,
  env: Record<string, string | undefined> = process.env,
  replacement = TRAINER_REDACTION,
): string {
  let text = normalizeForPrivacy(String(input ?? ''));
  for (const [name, value] of Object.entries(env)) {
    if (!SECRET_ENV.test(name) || !value || value.trim().length < 8) continue;
    text = text.split(normalizeForPrivacy(value.trim())).join(replacement);
  }
  text = redactIntroducedName(text, replacement);
  if (/^\s*\+?\d(?:[\s().-]*\d){7,8}\s*$/.test(text)) return replacement;
  for (const pattern of SENSITIVE_PATTERNS) {
    text = text.replace(new RegExp(pattern.source, pattern.flags), replacement);
  }
  return text;
}

export function containsSensitiveTrainerText(input: unknown): boolean {
  const value = String(input ?? '');
  return redactTrainerText(value) !== normalizeForPrivacy(value);
}

/** Scrub again on egress, including old rows written before the logging guard. */
export function sanitizeTrainerData<T>(
  value: T,
  env: Record<string, string | undefined> = process.env,
): T {
  const visit = (item: unknown, depth: number): unknown => {
    if (typeof item === 'string') return redactTrainerText(item, env);
    if (item === null || typeof item !== 'object') return item;
    if (depth >= 12) return TRAINER_REDACTION;
    if (Array.isArray(item)) return item.map(entry => visit(entry, depth + 1));
    const row = item as Record<string, unknown>;
    return Object.fromEntries(Object.entries(item).map(([key, entry]) => [
      redactTrainerText(key, env),
      PRIVATE_FIELD.test(key) ? TRAINER_REDACTION
        // Historical normalization may remove @, punctuation, and secret prefixes.
        // Rebuild it from the scrubbed raw query instead of releasing that old value.
        : key === 'normalized_query' ? (typeof row.raw_query === 'string'
          ? redactTrainerText(row.raw_query, env).toLowerCase() : TRAINER_REDACTION)
          : visit(entry, depth + 1),
    ]));
  };
  return visit(value, 0) as T;
}

/** Keep product terms useful without persisting the contact/secret part of a miss. */
export function sanitizeSearchMissQuery(input: unknown): string {
  const text = redactTrainerText(input, process.env, '').replace(/\s+/g, ' ').trim().slice(0, 200);
  return /\p{L}/u.test(text) && text.length >= 2 ? text : '';
}
