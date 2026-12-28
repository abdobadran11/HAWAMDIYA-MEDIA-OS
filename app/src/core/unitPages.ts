import { isAllowedImage } from './site';
import { UNITS, type UnitId } from './units';

export const SOCIAL_NETWORKS = ['facebook', 'instagram', 'youtube', 'tiktok'] as const;
export type SocialNetwork = (typeof SOCIAL_NETWORKS)[number];
export const SOCIAL_LABELS: Record<SocialNetwork, string> = { facebook: 'فيسبوك', instagram: 'إنستجرام', youtube: 'يوتيوب', tiktok: 'تيك توك' };
export interface UnitPage extends Partial<Record<SocialNetwork, string>> { id: UnitId; unit: UnitId; about: string; secretary: string; phone: string; email: string; address: string; logo?: string; cover?: string }

export const emptyUnitPage = (id: UnitId): UnitPage => ({ id, unit: id, about: '', secretary: '', phone: '', email: '', address: '' });
export const unitPageOf = (pages: UnitPage[], id: UnitId): UnitPage => ({ ...emptyUnitPage(id), ...pages.find((p) => p.id === id) });
export const isPageEmpty = (p: UnitPage) => Object.entries(p).every(([k, v]) => k === 'id' || k === 'unit' || !v);

export function validateUnitPage(p: UnitPage): string | null {
  if (!UNITS.some((u) => u.id === p.id) || p.unit !== p.id) return 'أمانة غير معروفة';
  if (Object.values(p).some((v) => typeof v === 'string' && /<[a-z!/]|javascript:|data:text\/html/i.test(v))) return 'لا يُسمح بوسوم أو روابط برمجية في النص';
  if (p.about.length > 3000) return 'النبذة أطول من المسموح (3000 حرف)';
  if (p.address.length > 200 || p.secretary.length > 200) return 'النص أطول من المسموح';
  if (!/^[0-9+ ()-]{0,25}$/.test(p.phone)) return 'رقم الهاتف غير صحيح';
  if (p.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(p.email)) return 'البريد الإلكتروني غير صحيح';
  for (const n of SOCIAL_NETWORKS) if (p[n] && !new RegExp(`^https://(www\\.|m\\.|web\\.)?${n}\\.com/[A-Za-z0-9._~:/?#@!$&()*+,;=%-]+$`).test(p[n])) return `رابط ${SOCIAL_LABELS[n]} يجب أن يبدأ بـ https://www.${n}.com/`;
  for (const src of [p.logo, p.cover]) if (src && !isAllowedImage(src)) return 'مسار الصورة غير مسموح';
  return null;
}
