/** Applies compiled design CSS (variables only, produced by core/design.compileCss from validated tokens) to the page. An empty string removes it. */
const ID = 'hm-design-vars';
export function applyDesignCss(css: string, doc: Document = document): void {
  let el = doc.getElementById(ID) as HTMLStyleElement | null;
  if (!css) { el?.remove(); return; }
  if (!el) { el = doc.createElement('style'); el.id = ID; doc.head.appendChild(el); }
  if (el.textContent !== css) el.textContent = css;
}
