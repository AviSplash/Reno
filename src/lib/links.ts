import type { Link, LinkKind } from './model';
import { uid } from './id';

const STORES: { match: RegExp; name: string }[] = [
  { match: /(^|\.)homedepot\.(com|ca)$/, name: 'Home Depot' },
  { match: /(^|\.)lowes\.(com|ca)$/, name: "Lowe's" },
  { match: /(^|\.)amazon\.[a-z.]+$/, name: 'Amazon' },
  { match: /(^|\.)amzn\.(to|com)$/, name: 'Amazon' },
  { match: /(^|\.)menards\.com$/, name: 'Menards' },
  { match: /(^|\.)flooranddecor\.com$/, name: 'Floor & Decor' },
  { match: /(^|\.)acehardware\.com$/, name: 'Ace Hardware' },
  { match: /(^|\.)wayfair\.(com|ca)$/, name: 'Wayfair' },
  { match: /(^|\.)ikea\.com$/, name: 'IKEA' },
  { match: /(^|\.)walmart\.com$/, name: 'Walmart' },
  { match: /(^|\.)build\.com$/, name: 'Build.com' },
  { match: /(^|\.)rockler\.com$/, name: 'Rockler' },
  { match: /(^|\.)woodcraft\.com$/, name: 'Woodcraft' },
  { match: /(^|\.)harborfreight\.com$/, name: 'Harbor Freight' },
  { match: /(^|\.)sherwin-williams\.com$/, name: 'Sherwin-Williams' },
  { match: /(^|\.)behr\.com$/, name: 'Behr' },
  { match: /(^|\.)tilebar\.com$/, name: 'TileBar' },
];

export function normalizeUrl(raw: string): string | null {
  const s = raw.trim();
  if (!s) return null;
  const withProto = /^[a-z][a-z0-9+.-]*:\/\//i.test(s) ? s : `https://${s}`;
  try {
    const u = new URL(withProto);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    if (!u.hostname.includes('.')) return null;
    return u.toString();
  } catch {
    return null;
  }
}

function host(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '').toLowerCase();
  } catch {
    return '';
  }
}

export function youtubeId(url: string): string | null {
  try {
    const u = new URL(url);
    const h = u.hostname.replace(/^www\.|^m\./, '');
    if (h === 'youtu.be') return u.pathname.slice(1).split('/')[0] || null;
    if (h === 'youtube.com' || h === 'youtube-nocookie.com' || h === 'music.youtube.com') {
      if (u.pathname === '/watch') return u.searchParams.get('v');
      const m = u.pathname.match(/^\/(embed|shorts|live|v)\/([\w-]{6,})/);
      if (m) return m[2];
    }
  } catch {
    /* ignore */
  }
  return null;
}

export function youtubeStart(url: string): number {
  try {
    const t = new URL(url).searchParams.get('t') || new URL(url).searchParams.get('start');
    if (!t) return 0;
    const m = t.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s?)?$/);
    if (!m) return 0;
    return (parseInt(m[1] || '0') * 3600 + parseInt(m[2] || '0') * 60 + parseInt(m[3] || '0')) | 0;
  } catch {
    return 0;
  }
}

export function storeName(url: string): string | null {
  const h = host(url);
  for (const s of STORES) if (s.match.test(h)) return s.name;
  return null;
}

export function detectKind(url: string): LinkKind {
  if (youtubeId(url) || /(^|\.)vimeo\.com$/.test(host(url))) return 'video';
  if (storeName(url)) return 'store';
  return 'guide';
}

export function makeLink(url: string, label?: string, kind?: LinkKind): Link | null {
  const n = normalizeUrl(url);
  if (!n) return null;
  const k = kind ?? detectKind(n);
  return { id: uid(), url: n, label: label?.trim() || defaultLabel(n, k), kind: k };
}

export function defaultLabel(url: string, kind: LinkKind): string {
  if (kind === 'store') return storeName(url) ?? host(url);
  if (kind === 'video') return youtubeId(url) ? 'YouTube video' : 'Video';
  return host(url) || url;
}

export function linkKind(l: Link): LinkKind {
  return l.kind ?? detectKind(l.url);
}

/** Search links for a product or how-to, no API keys needed. */
export function searchLinks(query: string): { label: string; url: string; kind: LinkKind }[] {
  const q = encodeURIComponent(query.trim());
  if (!q) return [];
  return [
    { label: 'Home Depot', url: `https://www.homedepot.com/s/${q}`, kind: 'store' },
    { label: "Lowe's", url: `https://www.lowes.com/search?searchTerm=${q}`, kind: 'store' },
    { label: 'Amazon', url: `https://www.amazon.com/s?k=${q}`, kind: 'store' },
    { label: 'Menards', url: `https://www.menards.com/main/search.html?search=${q}`, kind: 'store' },
    { label: 'Floor & Decor', url: `https://www.flooranddecor.com/search?q=${q}`, kind: 'store' },
    { label: 'YouTube how-to', url: `https://www.youtube.com/results?search_query=${encodeURIComponent(`how to install ${query.trim()}`)}`, kind: 'video' },
  ];
}

export function youtubeThumb(id: string): string {
  return `https://i.ytimg.com/vi/${id}/mqdefault.jpg`;
}

export function youtubeEmbed(id: string, start = 0): string {
  return `https://www.youtube-nocookie.com/embed/${id}?rel=0${start ? `&start=${start}` : ''}`;
}
