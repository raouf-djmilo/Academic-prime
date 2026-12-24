// Pure TypeScript helper for rendering dynamic VS Room SVG preview cards client-side (zero emojis, XSS-safe).

const AVATAR_GRADIENTS: Array<[string, string]> = [
  ['#0EA5E9', '#0284C7'],
  ['#10B981', '#059669'],
  ['#6366F1', '#4F46E5'],
  ['#F59E0B', '#D97706'],
  ['#EC4899', '#DB2777'],
  ['#14B8A6', '#0D9488'],
];

export function escapeSvgText(input: string): string {
  return String(input ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getInitials(name: string): string {
  const clean = String(name || 'P').trim();
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  return clean.slice(0, 2).toUpperCase() || 'P';
}

function pickGradient(seed: string): [string, string] {
  let h = 0;
  for (let i = 0; i < seed.length; i += 1) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  return AVATAR_GRADIENTS[h % AVATAR_GRADIENTS.length];
}

export function buildRoomPreviewSvgDataUri(params: {
  roomCode: string;
  gameTitle: string;
  hostName: string;
  opponentName?: string;
}): string {
  const code = escapeSvgText(params.roomCode.toUpperCase().slice(0, 10));
  const title = escapeSvgText(params.gameTitle.slice(0, 26));
  const hName = escapeSvgText(params.hostName.slice(0, 16));
  const hasOpp = Boolean(params.opponentName?.trim());
  const oName = hasOpp ? escapeSvgText((params.opponentName || '').slice(0, 16)) : 'Open Seat';
  const [hc1, hc2] = pickGradient(params.hostName || 'host');
  const [oc1, oc2] = pickGradient(params.opponentName || code);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="220" viewBox="0 0 600 220" fill="none">
  <defs>
    <linearGradient id="h" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="${hc1}"/><stop offset="100%" stop-color="${hc2}"/></linearGradient>
    <linearGradient id="o" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="${oc1}"/><stop offset="100%" stop-color="${oc2}"/></linearGradient>
  </defs>
  <rect width="600" height="220" rx="24" fill="#F0F9FF" stroke="#BAE6FD" stroke-width="2"/>
  <text x="28" y="38" font-family="Inter,Arial,sans-serif" font-size="16" font-weight="900" fill="#0F172A">${title}</text>
  <rect x="466" y="18" width="110" height="30" rx="15" fill="#0F172A"/>
  <text x="521" y="38" text-anchor="middle" font-family="ui-monospace,monospace" font-size="13" font-weight="900" letter-spacing="1.5" fill="#FFF">${code}</text>
  <circle cx="170" cy="112" r="36" fill="url(#h)"/>
  <text x="170" y="122" text-anchor="middle" font-family="Inter,Arial,sans-serif" font-size="22" font-weight="900" fill="#FFF">${escapeSvgText(getInitials(params.hostName))}</text>
  <text x="170" y="176" text-anchor="middle" font-family="Inter,Arial,sans-serif" font-size="15" font-weight="800" fill="#0F172A">${hName}</text>
  <circle cx="300" cy="112" r="24" fill="#FFF" stroke="#CBD5E1" stroke-width="2"/>
  <text x="300" y="118" text-anchor="middle" font-family="Inter,Arial,sans-serif" font-size="13" font-weight="900" fill="#334155">VS</text>
  ${
    hasOpp
      ? `<circle cx="430" cy="112" r="36" fill="url(#o)"/><text x="430" y="122" text-anchor="middle" font-family="Inter,Arial,sans-serif" font-size="22" font-weight="900" fill="#FFF">${escapeSvgText(getInitials(params.opponentName || ''))}</text>`
      : `<circle cx="430" cy="112" r="34" fill="#E0F2FE" stroke="#38BDF8" stroke-width="2.5" stroke-dasharray="6 5"/><text x="430" y="122" text-anchor="middle" font-family="Inter,Arial,sans-serif" font-size="28" font-weight="700" fill="#0284C7">+</text>`
  }
  <text x="430" y="176" text-anchor="middle" font-family="Inter,Arial,sans-serif" font-size="15" font-weight="800" fill="${hasOpp ? '#0F172A' : '#0284C7'}">${oName}</text>
</svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}
