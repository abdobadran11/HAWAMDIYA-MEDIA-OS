/**
 * Media-link validation and embed planning.
 * Only https URLs on known hosts are accepted. Embeds use each platform's official player/plugin URL.
 * Nothing is fetched here: previews that need a network call are produced later, when the platform allows it.
 */
export type LinkKind =
  | 'facebook_video' | 'facebook_reel' | 'facebook_post' | 'facebook_page'
  | 'youtube_video' | 'youtube_short'
  | 'google_drive_file' | 'google_drive_folder';

export interface ParsedLink {
  ok: true;
  kind: LinkKind;
  url: string;          // normalised, https
  id?: string;
  embedUrl?: string;    // official embed, when the platform allows it
  embeddable: boolean;
  label: string;
}
export interface InvalidLink { ok: false; error: string }

const FB_HOSTS = new Set(['facebook.com', 'www.facebook.com', 'm.facebook.com', 'web.facebook.com', 'fb.watch', 'fb.com', 'www.fb.com']);
const YT_HOSTS = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com', 'youtu.be', 'www.youtu.be']);
const DRIVE_HOSTS = new Set(['drive.google.com']);
const YT_ID = /^[A-Za-z0-9_-]{11}$/;

export const KIND_LABELS: Record<LinkKind, string> = {
  facebook_video: 'فيديو فيسبوك', facebook_reel: 'ريل فيسبوك', facebook_post: 'منشور فيسبوك', facebook_page: 'صفحة فيسبوك',
  youtube_video: 'فيديو يوتيوب', youtube_short: 'يوتيوب شورتس', google_drive_file: 'ملف Google Drive', google_drive_folder: 'مجلد Google Drive',
};

export function parseMediaLink(raw: string): ParsedLink | InvalidLink {
  const text = (raw ?? '').trim();
  if (!text) return { ok: false, error: 'الرابط فارغ' };
  if (text.length > 2048) return { ok: false, error: 'الرابط طويل جدًا' };
  let u: URL;
  try { u = new URL(text); } catch { return { ok: false, error: 'صيغة الرابط غير صحيحة' }; }
  if (u.protocol !== 'https:') return { ok: false, error: 'يُقبل فقط رابط https' };
  if (u.username || u.password) return { ok: false, error: 'الرابط يحتوي بيانات دخول غير مسموحة' };
  const host = u.hostname.toLowerCase();
  const path = u.pathname;

  if (YT_HOSTS.has(host)) {
    let id: string | null = null; let short = false;
    if (host.endsWith('youtu.be')) id = path.split('/')[1] ?? null;
    else if (path.startsWith('/shorts/')) { id = path.split('/')[2] ?? null; short = true; }
    else if (path.startsWith('/embed/')) id = path.split('/')[2] ?? null;
    else if (path === '/watch') id = u.searchParams.get('v');
    if (!id || !YT_ID.test(id)) return { ok: false, error: 'تعذر استخراج معرّف فيديو يوتيوب' };
    return {
      ok: true, kind: short ? 'youtube_short' : 'youtube_video', id, embeddable: true,
      url: short ? `https://www.youtube.com/shorts/${id}` : `https://www.youtube.com/watch?v=${id}`,
      embedUrl: `https://www.youtube-nocookie.com/embed/${id}`, label: short ? KIND_LABELS.youtube_short : KIND_LABELS.youtube_video,
    };
  }

  if (FB_HOSTS.has(host)) {
    const clean = `https://www.facebook.com${path}${u.search}`;
    const isReel = /\/reel\//.test(path) || /\/share\/r\//.test(path);
    const isVideo = /\/videos?\//.test(path) || host === 'fb.watch' || path === '/watch' || /\/share\/v\//.test(path);
    const isPost = /\/posts\//.test(path) || /\/permalink/.test(path) || path === '/permalink.php' || /\/share\/p\//.test(path) || /story\.php/.test(path);
    // A page/profile link (numeric id, /people/<name>/<id>, profile.php?id=, or a /share/<token>/ root) is a source reference only.
    const numericId = path.match(/^\/(?:people\/[^/]+\/)?(\d{8,})\/?$/)?.[1] ?? (path === '/profile.php' ? u.searchParams.get('id') : null);
    const idOk = numericId !== null && /^\d{8,}$/.test(numericId);
    const isShareRoot = /^\/share\/[A-Za-z0-9]{6,}\/?$/.test(path);
    if (!isReel && !isVideo && !isPost && (idOk || isShareRoot)) {
      const pageUrl = idOk ? `https://www.facebook.com/profile.php?id=${numericId}` : `https://www.facebook.com${path}`;
      return { ok: true, kind: 'facebook_page', id: idOk ? numericId : undefined, url: pageUrl, embeddable: false, label: KIND_LABELS.facebook_page };
    }
    const kind: LinkKind | null = isReel ? 'facebook_reel' : isVideo ? 'facebook_video' : isPost ? 'facebook_post' : null;
    if (!kind) return { ok: false, error: 'رابط فيسبوك غير معروف النوع (فيديو أو ريل أو منشور)' };
    const url = host === 'fb.watch' ? text : clean;
    const plugin = kind === 'facebook_post' ? 'post' : 'video';
    return {
      ok: true, kind, url, embeddable: true, label: KIND_LABELS[kind],
      // Official Facebook embed plugin; the platform may still refuse to render for privacy settings -> UI shows "open original".
      embedUrl: `https://www.facebook.com/plugins/${plugin}.php?href=${encodeURIComponent(url)}&show_text=false`,
    };
  }

  if (DRIVE_HOSTS.has(host)) {
    const file = path.match(/^\/file\/d\/([A-Za-z0-9_-]{10,})/);
    const folder = path.match(/^\/drive\/folders\/([A-Za-z0-9_-]{10,})/);
    if (file) return { ok: true, kind: 'google_drive_file', id: file[1], embeddable: true, url: `https://drive.google.com/file/d/${file[1]}/view`, embedUrl: `https://drive.google.com/file/d/${file[1]}/preview`, label: KIND_LABELS.google_drive_file };
    if (folder) return { ok: true, kind: 'google_drive_folder', id: folder[1], embeddable: false, url: `https://drive.google.com/drive/folders/${folder[1]}`, label: KIND_LABELS.google_drive_folder };
    return { ok: false, error: 'رابط Google Drive غير مدعوم (ملف أو مجلد فقط)' };
  }

  return { ok: false, error: 'المنصة غير مدعومة (فيسبوك، يوتيوب، Google Drive)' };
}

/** Frame hosts allowed in `<iframe src>` — used by the embed component and tested. */
export function isAllowedEmbedUrl(url: string): boolean {
  try {
    const u = new URL(url);
    if (u.protocol !== 'https:') return false;
    return (
      (u.hostname === 'www.youtube-nocookie.com' && u.pathname.startsWith('/embed/')) ||
      (u.hostname === 'www.facebook.com' && u.pathname.startsWith('/plugins/')) ||
      (u.hostname === 'drive.google.com' && /^\/file\/d\/[A-Za-z0-9_-]+\/preview$/.test(u.pathname))
    );
  } catch { return false; }
}
