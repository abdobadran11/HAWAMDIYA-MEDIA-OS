/**
 * Media-link validation and embed planning.
 * Only https URLs on known hosts are accepted. Embeds use each platform's official player/plugin URL.
 * Nothing is fetched here: previews that need a network call are produced later, when the platform allows it.
 */
export type LinkKind =
  | 'facebook_video' | 'facebook_reel' | 'facebook_post' | 'facebook_page'
  | 'youtube_video' | 'youtube_short'
  | 'google_drive_file' | 'google_drive_folder'
  | 'google_doc' | 'google_sheet' | 'google_slides'
  | 'external_link';

/** What an external link points at, judged from its file extension only (nothing is fetched). */
export type ExternalType = 'image' | 'video' | 'document' | 'other';

export interface ParsedLink {
  ok: true;
  kind: LinkKind;
  url: string;          // normalised, https
  id?: string;
  embedUrl?: string;    // official embed, when the platform allows it
  embeddable: boolean;
  label: string;
  externalType?: ExternalType;   // only for kind 'external_link'
}
export interface InvalidLink { ok: false; error: string }

const FB_HOSTS = new Set(['facebook.com', 'www.facebook.com', 'm.facebook.com', 'web.facebook.com', 'fb.watch', 'fb.com', 'www.fb.com']);
const YT_HOSTS = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com', 'youtu.be', 'www.youtu.be']);
const DRIVE_HOSTS = new Set(['drive.google.com']);
const YT_ID = /^[A-Za-z0-9_-]{11}$/;

export const KIND_LABELS: Record<LinkKind, string> = {
  facebook_video: 'فيديو فيسبوك', facebook_reel: 'ريل فيسبوك', facebook_post: 'منشور فيسبوك', facebook_page: 'صفحة فيسبوك',
  youtube_video: 'فيديو يوتيوب', youtube_short: 'يوتيوب شورتس', google_drive_file: 'ملف Google Drive', google_drive_folder: 'مجلد Google Drive',
  google_doc: 'مستند Google Docs', google_sheet: 'جدول Google Sheets', google_slides: 'عرض Google Slides', external_link: 'رابط خارجي',
};
export const EXTERNAL_LABELS: Record<ExternalType, string> = { image: 'صورة خارجية', video: 'فيديو خارجي', document: 'مستند خارجي', other: 'رابط خارجي' };
const EXT: Record<string, ExternalType> = {
  jpg: 'image', jpeg: 'image', png: 'image', gif: 'image', webp: 'image', avif: 'image',
  mp4: 'video', webm: 'video', mov: 'video', m4v: 'video',
  pdf: 'document', doc: 'document', docx: 'document', xls: 'document', xlsx: 'document', ppt: 'document', pptx: 'document', txt: 'document', odt: 'document',
};
const DOC_HOSTS = new Set(['docs.google.com']);
const ID_RE = /^[A-Za-z0-9_-]{10,}$/;
const KEY_RE = /^[A-Za-z0-9_-]{6,40}$/;
/** Suffixes that never name a public site (home networks, reserved test names). A bare IP or a one-label host is refused separately. */
const PRIVATE_SUFFIX = /\.(local|localhost|internal|lan|home|corp|test|invalid|example|intranet|private)$/;
const TRACKING = /^(utm_[a-z]+|fbclid|gclid|mc_eid|igshid)$/i;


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

  if (DRIVE_HOSTS.has(host)) return parseDrive(u);
  if (DOC_HOSTS.has(host)) return parseGoogleDoc(u);
  if (host === 'google.com' || host.endsWith('.google.com') || host.endsWith('.googleusercontent.com')) {
    return { ok: false, error: 'رابط Google غير مدعوم (Drive أو Docs أو Sheets أو Slides فقط)' };
  }
  return parseExternal(u);
}

/** Drive links come in many shapes (/file/d/, /open?id=, /uc?id=, /drive/u/0/folders/, /folderview?id=). All are reduced to one canonical form, so the same file cannot be registered twice. */
function parseDrive(u: URL): ParsedLink | InvalidLink {
  const path = u.pathname;
  const fileId = path.match(/^\/file\/(?:u\/\d+\/)?d\/([A-Za-z0-9_-]{10,})/)?.[1]
    ?? (path === '/open' || path === '/uc' ? u.searchParams.get('id') : null);
  const folderId = path.match(/^\/drive\/(?:u\/\d+\/|mobile\/)?folders\/([A-Za-z0-9_-]{10,})/)?.[1]
    ?? (path === '/folderview' || path === '/embeddedfolderview' ? u.searchParams.get('id') : null);
  const key = u.searchParams.get('resourcekey');
  const rk = key && KEY_RE.test(key) ? `?resourcekey=${key}` : '';   // older shared files need their resource key to open
  if (fileId && ID_RE.test(fileId) && !folderId) {
    return { ok: true, kind: 'google_drive_file', id: fileId, embeddable: true, url: `https://drive.google.com/file/d/${fileId}/view${rk}`, embedUrl: `https://drive.google.com/file/d/${fileId}/preview${rk}`, label: KIND_LABELS.google_drive_file };
  }
  if (folderId && ID_RE.test(folderId)) {
    // The official folder viewer lists the contents only to people who may see the folder; it is not an API call and needs no sign-in to this system.
    return { ok: true, kind: 'google_drive_folder', id: folderId, embeddable: true, url: `https://drive.google.com/drive/folders/${folderId}${rk}`, embedUrl: `https://drive.google.com/embeddedfolderview?id=${folderId}#list`, label: KIND_LABELS.google_drive_folder };
  }
  return { ok: false, error: 'رابط Google Drive غير مدعوم (ملف أو مجلد فقط)' };
}

const DOC_KINDS = { document: ['google_doc', 'document'], spreadsheets: ['google_sheet', 'spreadsheets'], presentation: ['google_slides', 'presentation'] } as const;
function parseGoogleDoc(u: URL): ParsedLink | InvalidLink {
  const m = u.pathname.match(/^\/(document|spreadsheets|presentation)\/(?:u\/\d+\/)?d\/(e\/)?([A-Za-z0-9_-]{10,})/);
  if (!m) return { ok: false, error: 'رابط Google Docs غير مدعوم (مستند أو جدول أو عرض فقط، وليس النماذج)' };
  if (m[2]) return { ok: false, error: 'روابط «النشر على الويب» غير مدعومة؛ استخدم رابط المشاركة من زر «مشاركة»' };
  const [kind, seg] = DOC_KINDS[m[1] as keyof typeof DOC_KINDS]; const id = m[3];
  return { ok: true, kind, id, embeddable: true, url: `https://docs.google.com/${seg}/d/${id}/edit`, embedUrl: `https://docs.google.com/${seg}/d/${id}/preview`, label: KIND_LABELS[kind] };
}

/** Any other public https page or file. Never embedded and never loaded by this system: it is shown as a link only, so a visitor's address is not passed to a third party until they choose to open it. */
function parseExternal(u: URL): ParsedLink | InvalidLink {
  const host = u.hostname.toLowerCase();
  if (u.port) return { ok: false, error: 'المنافذ غير مسموحة في الروابط الخارجية' };
  if (host.startsWith('[') || /^[0-9.]+$/.test(host)) return { ok: false, error: 'عناوين IP غير مسموحة؛ استخدم اسم موقع' };
  if (!host.includes('.') || PRIVATE_SUFFIX.test(host) || host.endsWith('.')) return { ok: false, error: 'الرابط لا يشير إلى موقع عام' };
  if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(host)) return { ok: false, error: 'اسم الموقع غير صالح' };
  const keep = [...u.searchParams].filter(([k]) => !TRACKING.test(k));
  const search = keep.length ? `?${new URLSearchParams(keep).toString()}` : '';
  const url = `https://${host}${u.pathname}${search}`;
  const ext = u.pathname.split('.').pop()?.toLowerCase() ?? '';
  const externalType: ExternalType = u.pathname.includes('.') ? (EXT[ext] ?? 'other') : 'other';
  return { ok: true, kind: 'external_link', url, embeddable: false, label: `${EXTERNAL_LABELS[externalType]} — ${host}`, externalType };
}

/** Why a link may not show as expected, in plain Arabic, so the author is not surprised at review time. */
export function linkAdvice(link: ParsedLink): string | null {
  switch (link.kind) {
    case 'google_drive_file': return 'تأكد أن المشاركة «أي شخص لديه الرابط — عارض»؛ إن كان الملف خاصًا سيظهر للزائر طلب الوصول بدل المحتوى.';
    case 'google_drive_folder': return 'يعرض المجلد محتوياته فقط إن كان مشاركًا «أي شخص لديه الرابط». لا يُعرض محتوى المجلدات الخاصة، ولا يقرأ النظام حساب Drive ولا يطلب صلاحية عليه.';
    case 'google_doc': case 'google_sheet': case 'google_slides': return 'يُعرض المستند للقراءة فقط وبشرط مشاركته «أي شخص لديه الرابط». التعديلات اللاحقة في المستند الأصلي تظهر في العرض دون مراجعة؛ للمحتوى الرسمي ارفع نسخة PDF.';
    case 'external_link': return 'رابط خارجي يُعرض كرابط فقط ولا يُحمَّل داخل الموقع. المحتوى على موقع آخر قد يتغير أو يُحذف بعد الاعتماد.';
    default: return null;
  }
}

/** True when the link can stand as a document attachment. */
export const isDocumentLink = (l: ParsedLink) => l.kind.startsWith('google_drive') || l.kind === 'google_doc' || l.kind === 'google_sheet' || l.kind === 'google_slides' || (l.kind === 'external_link' && l.externalType === 'document');
/** True when the link can stand as the video of video content (a Drive file or external video file is the author's claim; the reviewer sees the preview before approving). */
export const isVideoLink = (l: ParsedLink) => /video|reel|short/.test(l.kind) || l.kind === 'google_drive_file' || (l.kind === 'external_link' && l.externalType === 'video');

/** Frame hosts allowed in `<iframe src>` — used by the embed component and tested. */
export function isAllowedEmbedUrl(url: string): boolean {
  try {
    const u = new URL(url);
    if (u.protocol !== 'https:') return false;
    return (
      (u.hostname === 'www.youtube-nocookie.com' && u.pathname.startsWith('/embed/')) ||
      (u.hostname === 'www.facebook.com' && u.pathname.startsWith('/plugins/')) ||
      (u.hostname === 'drive.google.com' && /^\/file\/d\/[A-Za-z0-9_-]+\/preview$/.test(u.pathname)) ||
      (u.hostname === 'drive.google.com' && u.pathname === '/embeddedfolderview' && /^[A-Za-z0-9_-]{10,}$/.test(u.searchParams.get('id') ?? '')) ||
      (u.hostname === 'docs.google.com' && /^\/(document|spreadsheets|presentation)\/d\/[A-Za-z0-9_-]+\/preview$/.test(u.pathname))
    );
  } catch { return false; }
}
