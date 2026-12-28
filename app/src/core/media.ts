export type AttachmentKind = 'video' | 'audio' | 'document';
export interface Attachment { kind: AttachmentKind; path: string; name: string }
export type UploadKind = 'image' | AttachmentKind;

export const MAX_UPLOAD_BYTES = 50 * 1024 * 1024;
export const ATTACHMENT_LABELS: Record<AttachmentKind, string> = { video: 'فيديو', audio: 'تسجيل صوتي', document: 'مستند PDF' };
const TYPES: Record<string, { kind: UploadKind; ext: string }> = {
  'image/jpeg': { kind: 'image', ext: 'jpg' }, 'image/png': { kind: 'image', ext: 'png' }, 'image/webp': { kind: 'image', ext: 'webp' },
  'video/mp4': { kind: 'video', ext: 'mp4' }, 'video/webm': { kind: 'video', ext: 'webm' },
  'audio/mpeg': { kind: 'audio', ext: 'mp3' }, 'audio/mp4': { kind: 'audio', ext: 'm4a' }, 'audio/x-m4a': { kind: 'audio', ext: 'm4a' },
  'application/pdf': { kind: 'document', ext: 'pdf' },
};
const EXTENSIONS: Record<UploadKind, string> = { image: 'jpg|png|webp', video: 'mp4|webm', audio: 'mp3|m4a', document: 'pdf' };
export const ACCEPT_IMAGES = 'image/jpeg,image/png,image/webp';
export const ACCEPT_ALL = Object.keys(TYPES).join(',');

const pathRule = (exts: string) => new RegExp(`^media/(hawamdiya|abu_nomros|shared)/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\\.(${exts})$`);
export const isUploadPath = (path: string, kind: UploadKind) => pathRule(EXTENSIONS[kind]).test(path);
export const isAttachment = (a: Attachment) => isUploadPath(a.path, a.kind) && a.name.length > 0 && a.name.length <= 120 && !/[<>]/.test(a.name);

export function planUpload(file: { type: string; size: number; name: string }, unit: string, id: string): { path: string; kind: UploadKind; name: string } {
  const t = TYPES[file.type];
  if (!t) throw new Error('نوع الملف غير مدعوم. المتاح: صور JPG وPNG وWebP، فيديو MP4 وWebM، صوت MP3 وM4A، ومستندات PDF');
  if (file.size > MAX_UPLOAD_BYTES) throw new Error('الملف أكبر من 50 ميجابايت. ارفعه على Drive أو YouTube وأضف رابطه');
  const name = file.name.replace(/\.[^.]+$/, '').replace(/[<>]/g, '').trim().slice(0, 120) || ATTACHMENT_LABELS[t.kind as AttachmentKind] || 'صورة';
  return { path: `media/${unit}/${id}.${t.ext}`, kind: t.kind, name };
}

let base = '';
export const setMediaBase = (url: string) => { base = url; };
export const mediaSrc = (path: string) => (path.startsWith('media/') ? `${base}${path.slice('media/'.length)}` : path);
