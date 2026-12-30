// Unified Content Safety & Moderation Rules for VoxDuel Worker (v2.8)
// Applied consistently across /custom-pack, /audit-turn, and /tts-question.
// Zero external dependencies, zero emojis.

export const UNSAFE_TERMS_RE =
  /\b(porn|porno|nude|nudes|nsfw|sex|explicit|rape|rapist|suicide|selfharm|self-harm|murder|bomb|terrorist|kill\s+myself|kill\s+yourself|kys|hate\s+speech|slur|nigger|faggot|slut|whore|bitch|fuck|fucking|motherfucker|shit|asshole|dick|pussy|cock|cunt)\b/i;

const MASKED_UNSAFE_TOKENS = [
  /^f[*#@$][a-z*#@$]{1,2}k(ing|ed|er|s)?$/,
  /^s[h*][i*1!]t(ty|s)?$/,
  /^b[*i1!]tch(es|ing)?$/,
  /^c[*u]nt(s)?$/,
  /^p[*o0]rn(o)?$/,
  /^r[*a@]p(e|ist)$/,
  /^f[*a@]gg?[*o0]t(s)?$/,
  /^n[*i1!]gg?er(s)?$/,
  /^a[s*$]{2}h[*o0]le(s)?$/,
];

export function containsUnsafeText(raw: unknown): boolean {
  const base = String(raw ?? '')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\r\n\t\x00-\x1f\x7f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!base) return false;
  let collapsed = base;
  for (let i = 0; i < 6; i += 1) {
    const next = collapsed.replace(/([a-z0-9@$])[.*_\-]+([a-z0-9@$])/gi, '$1$2');
    if (next === collapsed) break;
    collapsed = next;
  }
  // Also normalize common leetspeak evasions for safety checks only
  const normalized = collapsed
    .toLowerCase()
    .replace(/0/g, 'o')
    .replace(/1/g, 'i')
    .replace(/3/g, 'e')
    .replace(/4/g, 'a')
    .replace(/5/g, 's')
    .replace(/@/g, 'a')
    .replace(/\$/g, 's');
  if (UNSAFE_TERMS_RE.test(base) || UNSAFE_TERMS_RE.test(collapsed) || UNSAFE_TERMS_RE.test(normalized)) {
    return true;
  }
  const rawTokens = base.toLowerCase().split(/[^a-z0-9*#@$!]+/).filter(Boolean);
  for (const tok of rawTokens) {
    if (!/[*#@$!]/.test(tok)) continue;
    if (MASKED_UNSAFE_TOKENS.some((re) => re.test(tok))) return true;
  }
  return false;
}
