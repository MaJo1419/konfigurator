/**
 * 0.304 (Basti): wie ein Clip-Link in der Info-Karte läuft.
 * YouTube/Vimeo = eingebetteter Spieler, direkte Videodatei = Video-Element, sonst nur „im neuen Tab öffnen“.
 */
export type ClipPlay = { kind: 'embed'; src: string } | { kind: 'video'; src: string } | { kind: 'link'; src: string };

export function clipPlay(url: string): ClipPlay {
  let u: URL;
  try { u = new URL(url.trim()); } catch { return { kind: 'link', src: url }; }
  const host = u.hostname.replace(/^(www\.|m\.)/, '').toLowerCase();
  const yt = (id: string | null | undefined) => (id && /^[\w-]{6,20}$/.test(id) ? id : null);
  let id: string | null = null;
  if (host === 'youtu.be') id = yt(u.pathname.split('/')[1]);
  else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    id = yt(u.searchParams.get('v')) ?? yt(/^\/(?:embed|shorts|live|v)\/([^/?#]+)/.exec(u.pathname)?.[1]);
  }
  if (id) {
    const t = Number.parseInt(u.searchParams.get('t') ?? u.searchParams.get('start') ?? '', 10);
    return { kind: 'embed', src: `https://www.youtube-nocookie.com/embed/${id}?rel=0${t > 0 ? `&start=${t}` : ''}` };
  }
  if (host === 'vimeo.com') {
    const v = /^\/(\d+)/.exec(u.pathname)?.[1];
    if (v) return { kind: 'embed', src: `https://player.vimeo.com/video/${v}` };
  }
  if (host === 'player.vimeo.com') return { kind: 'embed', src: u.href };
  if (/\.(mp4|m4v|webm|ogv|mov)$/i.test(u.pathname)) return { kind: 'video', src: u.href };
  return { kind: 'link', src: u.href };
}
