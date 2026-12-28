import { describe, expect, it } from 'vitest';
import { DEFAULT_INTRO, introFrom, validateIntro, isAllowedImage } from '@/core/site';
import { isUploadPath, MAX_UPLOAD_BYTES, mediaSrc, planUpload, setMediaBase } from '@/core/media';
import { emptyUnitPage, validateUnitPage } from '@/core/unitPages';
import { validateContent } from '@/core/content';
import { inUnit } from '@/core/units';

const ID = '11111111-2222-4333-8444-555555555555';
const IMAGE = `media/hawamdiya/${ID}.webp`;

describe('uploaded files', () => {
  it('get a path under their unit, by type', () => {
    expect(planUpload({ type: 'image/png', size: 10, name: 'صورة <1>.png' }, 'abu_nomros', ID)).toEqual({ path: `media/abu_nomros/${ID}.png`, kind: 'image', name: 'صورة 1' });
    expect(planUpload({ type: 'application/pdf', size: 10, name: '.pdf' }, 'shared', ID)).toMatchObject({ kind: 'document', name: 'مستند PDF' });
  });
  it('are refused when too large or of another type', () => {
    expect(() => planUpload({ type: 'image/svg+xml', size: 1, name: 'x.svg' }, 'shared', ID)).toThrow(/غير مدعوم/);
    expect(() => planUpload({ type: 'video/mp4', size: MAX_UPLOAD_BYTES + 1, name: 'x.mp4' }, 'shared', ID)).toThrow(/50/);
  });
  it('are only accepted by their exact path', () => {
    expect(isUploadPath(IMAGE, 'image')).toBe(true); expect(isAllowedImage(IMAGE)).toBe(true);
    for (const bad of [`media/other/${ID}.webp`, `media/hawamdiya/../${ID}.webp`, `media/hawamdiya/${ID}.html`, `x${IMAGE}`]) expect(isAllowedImage(bad), bad).toBe(false);
    setMediaBase('https://files.example/'); expect(mediaSrc(IMAGE)).toBe(`https://files.example/hawamdiya/${ID}.webp`); expect(mediaSrc('brand/emblem.jpg')).toBe('brand/emblem.jpg'); setMediaBase('');
  });
  it('satisfy the types that need a file, and forged ones do not', () => {
    const item = { title: 'عنوان', summary: '', body: '', category: 'general' as const, tags: [], media: [], images: [] };
    const file = { kind: 'video' as const, path: `media/hawamdiya/${ID}.mp4`, name: 'فيديو' };
    expect(validateContent({ ...item, type: 'video' })).toMatch(/فيديو/); expect(validateContent({ ...item, type: 'video', files: [file] })).toBeNull();
    expect(validateContent({ ...item, type: 'video', files: [{ ...file, path: 'https://evil.example/a.mp4' }] })).toMatch(/غير مسموح/);
  });
});

describe('secretariat page', () => {
  const page = { ...emptyUnitPage('abu_nomros'), about: 'نبذة', phone: '+20 100', facebook: 'https://www.facebook.com/example' };
  it('accepts plain facts and official links', () => expect(validateUnitPage(page)).toBeNull());
  it.each([[{ about: '<script>x' }], [{ phone: 'abc' }], [{ email: 'x' }], [{ facebook: 'https://facebook.com.evil.example/x' }], [{ youtube: 'http://youtube.com/x' }], [{ logo: 'https://evil.example/x.png' }], [{ unit: 'hawamdiya' as const }]])('refuses %j', (over) => expect(validateUnitPage({ ...page, ...over })).toBeTruthy());
});

describe('intro and units', () => {
  it('unknown stored intros fall back to the default, and off stays off', () => {
    expect(introFrom({ scene: 'nope' })).toEqual(DEFAULT_INTRO); expect(introFrom(null)).toEqual(DEFAULT_INTRO); expect(introFrom({ scene: 'off', title: 'ع' }).scene).toBe('off');
    expect(validateIntro({ ...DEFAULT_INTRO, title: '' })).toBeTruthy(); expect(validateIntro({ ...DEFAULT_INTRO, title: '<b>' })).toBeTruthy(); expect(validateIntro(DEFAULT_INTRO)).toBeNull();
  });
  it('shared work belongs to both', () => { expect(inUnit({ unit: 'shared' }, 'abu_nomros')).toBe(true); expect(inUnit({ unit: 'hawamdiya' }, 'abu_nomros')).toBe(false); expect(inUnit({}, 'hawamdiya')).toBe(true); });
});
