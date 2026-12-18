import { DEFAULT_IDENTITY, DEFAULT_THEME_ID, DEFAULT_TOKENS, type DesignState, type DesignTheme } from '@/core/design';

/**
 * Design themes carried by the Preview seed (all synthetic):
 *  - the built-in default (the look the app shipped with; approved, cannot be edited or retired),
 *  - one approved sample, so "restore the previous version" can be shown end to end,
 *  - one sample waiting in review, so the approval step can be shown (submitted by the designer, approved by someone else).
 * The green one is an ordinary change; the royal one changes the party colour (official identity) so it shows the extra institutional gate.
 * None of them is a real brand decision; they exist to demonstrate the workflow.
 */
export function designSeed(iso: string): { designThemes: DesignTheme[]; designState: DesignState } {
  const rev = (by: string, note: string) => [{ at: iso, by, note }];
  const green = { ...DEFAULT_TOKENS, dark: { ...DEFAULT_TOKENS.dark, paper: '#06241C', surface: '#0E3B2E', line: '#C9A227', accent: '#E3C565', muted: '#A9CDBE' }, light: { ...DEFAULT_TOKENS.light, accent: '#0F6B4F', line: '#0F6B4F' }, brand: DEFAULT_TOKENS.brand };
  const royal = { ...DEFAULT_TOKENS, dark: { ...DEFAULT_TOKENS.dark, paper: '#0A1030', surface: '#16205F', accent: '#F2D06B', muted: '#B4BBE0' }, brand: { gold: '#E0B23C', red: '#C8102E' }, radius: 'lg' as const };
  return {
    designThemes: [
      { id: DEFAULT_THEME_ID, name: 'الهوية الأصلية', rev: 1, status: 'approved', builtin: true, tokens: DEFAULT_TOKENS, identity: DEFAULT_IDENTITY, notes: 'الشكل الذي صدر به التطبيق. لا يُعدَّل ولا يُسحب؛ يمكن الرجوع إليه دائمًا.', createdBy: 'system', approvedBy: 'system', approvedAt: iso, updatedAt: iso, revisions: rev('system', 'هوية أساسية مدمجة') },
      { id: 'dsn_demo_green', name: 'أخضر وذهبي (نموذج للعرض)', rev: 1, status: 'approved', tokens: green, identity: { ...DEFAULT_IDENTITY, unitName: 'الإعلام الرقمي (نموذج)' }, notes: 'نموذج صناعي لتغيير عادي (ألوان وخط) يُعرض به التفعيل والرجوع. ليس قرارًا بصريًا حقيقيًا.', createdBy: 'u_ds', submittedBy: 'u_ds', approvedBy: 'system', approvedAt: iso, updatedAt: iso, revisions: rev('system', 'نموذج صناعي معتمد للعرض') },
      { id: 'dsn_demo_royal', name: 'احتفالية بحواف مستديرة (مقترح للعرض)', rev: 1, status: 'in_review', tokens: royal, identity: { ...DEFAULT_IDENTITY, loginHeadline: 'أهلًا بفريق الإعلام', loginSubtitle: 'نموذج تجريبي لشاشة دخول مخصّصة' }, notes: 'مقترح صناعي يغيّر لون الهوية الأساسي، أي الهوية الرسمية: يحتاج اعتمادًا فنيًا من غير مُعدّه ثم اعتمادًا مؤسسيًا من الأمين العام قبل أن يفعّله أمين الإعلام أو نائبه (عرض لدورة الهوية الرسمية).', createdBy: 'u_ds', submittedBy: 'u_ds', updatedAt: iso, revisions: rev('u_ds', 'رُفع للاعتماد') },
    ],
    designState: { activeId: DEFAULT_THEME_ID, history: [] },
  };
}
