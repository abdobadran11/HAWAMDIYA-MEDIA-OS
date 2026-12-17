
## Batch 5 — Site Center (home sections, banners, counters)
- `src/core/site.ts`: section ordering/visibility, banner model (image/video/text/ticker) with HTML-free validation, schedule window, public whitelist shape.
- Permission `site.manage` (media head + deputy). Banner approval is independent: needs `content.approve`, never the submitter; any edit of an approved banner returns it to draft.
- `/app/site` admin page; public home renders sections in the configured order; reduced-motion safe carousel, no autoplay sound.
- Counters: content-backed counters are real; visit/visitor/online/view counters are synthetic in Preview and hidden in Stable (no collector built yet).
- Limitation: site config is local to Preview; Stable persistence needs migration 0008 (not applied). `DB_VERSION` 5→6 resets local Preview demo data.
- Tests: +21 unit (core/site, data/site), +4 E2E (desktop+mobile), a11y covers `/app/site`.
