# CLAUDE.md

اتبع `AGENTS.md` حرفيًا، وأضف:

- اللغة مع المالك: العربية. الرسائل والتقارير بالعربية، والكود والمعرّفات بالإنجليزية.
- بيئة التطوير سحابية (Claude Code Web). `gh api` (REST) هو المسار الوحيد لـ GitHub؛ GraphQL و`gh pr` مرفوضان.
- Supabase: طلبات `curl -H "Authorization: Bearer dummy" https://api.supabase.com/v1/projects/<ref>/database/query` يُستبدل فيها التوكن عبر الوكيل. للقراءة فقط ما لم يأذن المالك صراحةً. لا تعرض نتائج تحوي بيانات شخصية.
- ملاحظات التنفيذ:
  - كل إجراء في `app/src/data/actions.ts` يستدعي `st.require(perm)`؛ أضف اختبارًا في `app/tests` لكل صلاحية جديدة (النجاح والفشل).
  - الاعتمادات لا تُعدَّل: القرار يُلحَق فقط (`decide`)؛ التعديل الجوهري يرفع `version` ويُسقط الاعتماد.
  - الصفحات العامة تقرأ فقط من `app/src/data/selectors.ts` (قوائم بيضاء).
  - النسخة المشتركة: `npm run build:live` (إعدادها `app/live.config.json`، والمفتاح العام فقط).
  - Preview: `vite build --mode preview`. Stable: `vite build` (لا بيانات عامة، الدخول معطّل، لا يُنشر دون اعتماد).
  - اختبارات RLS تحمّل `supabase/migrations` على PGlite؛ أي migration جديدة تحتاج اختبارات نجاح/فشل + سكربت رجوع.
- التزامات Git: أضف سطري Co-Authored-By وClaude-Session حسب تعليمات الجلسة.
