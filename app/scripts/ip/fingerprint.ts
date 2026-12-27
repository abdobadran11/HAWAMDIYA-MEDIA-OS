import ts from 'typescript';
import { sha256, walk, readBytes } from './util.ts';

/**
 * Code and asset fingerprints. Nothing here executes the code it reads: files are parsed, never evaluated.
 *
 * Layers (each answers a different question):
 *  - exact:      SHA-256 of the bytes                           → identical file
 *  - normalized: SHA-256 of the token stream without trivia     → same code, different formatting/comments
 *  - structure:  syntax-kind sequence with names and literals erased, types and imports dropped, equivalent
 *                function forms unified; winnowed k-gram hashes  → same code after renaming, minifying, re-ordering
 *  - units:      one structural hash per top-level function/class/component → reuse of individual components
 */
export const FP_SCHEMA = 2;   // 2: stable syntax ids (fingerprints stored under 1 are not comparable)
const CODE_EXT = /\.(tsx?|jsx?|mjs|cjs)$/i;
const ASSET_EXT = /\.(png|jpe?g|webp|gif|ico|svg|woff2?|ttf|mp4|webm|mp3|css|webmanifest)$/i;
const K = 7;              // k-gram length (syntax tokens)
const WINDOW = 5;         // winnowing window
export const MIN_UNIT_SIZE = 30;

export interface UnitFp { struct: string; size: number }
export interface FileFp { path: string; bytes: number; exact: string; normalized: string; nodes: number; units: UnitFp[]; shingles: number[] }
export interface AssetFp { path: string; bytes: number; exact: string; normalized?: string }
export interface ProjectFp { schema: number; projectId: string; files: FileFp[]; assets: AssetFp[] }

const kindIds = new Map<string, number>();
/**
 * The id of a syntax kind is derived from its name alone (FNV-1a). It used to be a counter in order of first appearance, so adding one file
 * could change the fingerprint of every file read after it, and a stored fingerprint was only comparable with one made in the same order.
 */
export const kid = (name: string): number => {
  let v = kindIds.get(name);
  if (v === undefined) { v = 2166136261; for (let i = 0; i < name.length; i++) v = Math.imul(v ^ name.charCodeAt(i), 16777619); v >>>= 0; kindIds.set(name, v); }
  return v;
};

const scriptKind = (path: string): ts.ScriptKind => (/\.tsx$/i.test(path) ? ts.ScriptKind.TSX : /\.jsx$/i.test(path) ? ts.ScriptKind.JSX : /\.tsx?$/i.test(path) ? ts.ScriptKind.TS : ts.ScriptKind.JS);

const isDropped = (n: ts.Node): boolean =>
  ts.isImportDeclaration(n) || ts.isImportEqualsDeclaration(n) || (ts.isExportDeclaration(n) && !!n.moduleSpecifier)
  || ts.isInterfaceDeclaration(n) || ts.isTypeAliasDeclaration(n) || ts.isTypeNode(n) || ts.isModifier(n) || ts.isEmptyStatement(n)
  || ts.isJsxText(n) || ts.isTypeParameterDeclaration(n) || ts.isDecorator(n);

/** Wrapper nodes that only carry type information or grouping are transparent. */
const isTransparent = (n: ts.Node): n is ts.AsExpression | ts.NonNullExpression | ts.ParenthesizedExpression | ts.SatisfiesExpression | ts.TypeAssertion =>
  ts.isAsExpression(n) || ts.isNonNullExpression(n) || ts.isParenthesizedExpression(n) || ts.isSatisfiesExpression(n) || ts.isTypeAssertionExpression(n);

/** Syntax-kind sequence of a node with names/literals/types erased. Equivalent function forms share one kind. */
export function structureOf(node: ts.Node): number[] {
  const out: number[] = [];
  const emit = (n: ts.Node): void => {
    if (isDropped(n)) return;
    if (isTransparent(n)) { emit(n.expression); return; }
    if (ts.isIdentifier(n) || ts.isPrivateIdentifier(n)) { out.push(kid('I')); return; }
    if (ts.isStringLiteralLike(n) || ts.isTemplateHead(n) || ts.isTemplateMiddle(n) || ts.isTemplateTail(n)) { out.push(kid('S')); return; }
    if (ts.isNumericLiteral(n) || ts.isBigIntLiteral(n)) { out.push(kid('N')); return; }
    if (n.kind === ts.SyntaxKind.TrueKeyword || n.kind === ts.SyntaxKind.FalseKeyword) { out.push(kid('B')); return; }
    if (ts.isFunctionDeclaration(n) || ts.isFunctionExpression(n) || ts.isArrowFunction(n) || ts.isMethodDeclaration(n)) {
      out.push(kid('FN'));
      n.parameters.forEach((p) => { out.push(kid('P')); if (p.initializer) emit(p.initializer); });
      if (n.body && !ts.isBlock(n.body)) { out.push(kid('Block'), kid('ReturnStatement')); emit(n.body); }   // `() => x` ≡ `() => { return x }`
      else if (n.body) { n.body.statements.forEach(emit); out.push(kid('Block')); }
      return;
    }
    if (ts.isVariableDeclarationList(n)) { out.push(kid('VD')); n.declarations.forEach(emit); return; }
    if (ts.isParameter(n)) { out.push(kid('P')); return; }
    out.push(kid(ts.SyntaxKind[n.kind]));
    ts.forEachChild(n, emit);
  };
  emit(node);
  return out;
}

const hashSeq = (seq: number[], from: number, len: number): number => {
  let h = 2166136261;
  for (let i = from; i < from + len; i++) { h ^= seq[i]; h = Math.imul(h, 16777619); }
  return h >>> 0;
};

/** Winnowing (Schleimer et al.): the minimum k-gram hash of every window; robust to insertions, deletions and re-ordering of blocks. */
export function winnow(seq: number[]): number[] {
  if (seq.length < K) return [];
  const hs: number[] = [];
  for (let i = 0; i + K <= seq.length; i++) hs.push(hashSeq(seq, i, K));
  const picked = new Set<number>();
  const last = Math.max(0, hs.length - WINDOW);
  for (let i = 0; i <= last; i++) {
    let m = Infinity;
    for (let j = i; j < Math.min(i + WINDOW, hs.length); j++) m = Math.min(m, hs[j]);
    picked.add(m);
  }
  return [...picked];
}

/** Token stream without whitespace and comments, joined by one space (kind-tagged so `a b` and `ab` differ). */
export function normalizedTokens(text: string, path: string): string {
  const scanner = ts.createScanner(ts.ScriptTarget.Latest, true, /\.(jsx|tsx)$/i.test(path) ? ts.LanguageVariant.JSX : ts.LanguageVariant.Standard, text);
  const toks: string[] = [];
  for (let t = scanner.scan(); t !== ts.SyntaxKind.EndOfFileToken; t = scanner.scan()) toks.push(scanner.getTokenText());
  return toks.join(' ');
}

const isFnLike = (n: ts.Node): n is ts.ArrowFunction | ts.FunctionExpression | ts.ClassExpression => ts.isArrowFunction(n) || ts.isFunctionExpression(n) || ts.isClassExpression(n);
/** The node whose structure identifies a unit: the function/class itself, not the declaration form around it (so `function f(){}` ≡ `const f = () => {}` ≡ `memo(() => {})`). */
function unitCore(st: ts.Statement): ts.Node[] {
  if (ts.isFunctionDeclaration(st) || ts.isClassDeclaration(st)) return [st];
  if (ts.isExportAssignment(st)) return [st.expression];
  if (!ts.isVariableStatement(st)) return [];
  return st.declarationList.declarations.flatMap((d) => {
    const i = d.initializer; if (!i) return [];
    if (isFnLike(i)) return [i];
    if (ts.isCallExpression(i)) { const inner = i.arguments.find(isFnLike); return inner ? [inner] : []; }
    return [];
  });
}

export function unitsOf(sf: ts.SourceFile): UnitFp[] {
  const units: UnitFp[] = [];
  for (const st of sf.statements) {
    for (const n of unitCore(st)) {
      const seq = structureOf(n);
      if (seq.length >= MIN_UNIT_SIZE) units.push({ struct: sha256(seq.join(',')).slice(0, 16), size: seq.length });
    }
  }
  return units;
}

export function fingerprintCode(path: string, bytes: Uint8Array): FileFp {
  const text = Buffer.from(bytes).toString('utf8');
  const sf = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true, scriptKind(path));
  const seq: number[] = [];
  for (const st of sf.statements) for (const k of structureOf(st)) seq.push(k);        // no spread: a bundled file can have 10^5+ nodes
  return { path, bytes: bytes.length, exact: sha256(bytes), normalized: sha256(normalizedTokens(text, path)), nodes: seq.length, units: unitsOf(sf), shingles: winnow(seq) };
}

/** SVG: comments, <metadata> and whitespace between tags are removed so a re-saved or watermarked copy still matches. */
export function normalizeSvg(text: string): string {
  return text.replace(/<!--[\s\S]*?-->/g, '').replace(/<metadata[\s\S]*?<\/metadata>/gi, '').replace(/>\s+</g, '><').replace(/\s+/g, ' ').trim();
}
const normalizeCss = (text: string) => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\s+/g, ' ').replace(/\s*([{}:;,])\s*/g, '$1').trim();

export function fingerprintAsset(path: string, bytes: Uint8Array): AssetFp {
  const fp: AssetFp = { path, bytes: bytes.length, exact: sha256(bytes) };
  if (/\.svg$/i.test(path)) fp.normalized = sha256(normalizeSvg(Buffer.from(bytes).toString('utf8')));
  else if (/\.css$/i.test(path)) fp.normalized = sha256(normalizeCss(Buffer.from(bytes).toString('utf8')));
  return fp;
}

export function fingerprintProject(root: string, projectId: string): ProjectFp {
  const files: FileFp[] = []; const assets: AssetFp[] = [];
  for (const f of walk(root)) {
    if (CODE_EXT.test(f.rel) && !/\.d\.ts$/.test(f.rel)) {
      const bytes = readBytes(f.abs);
      try { files.push(fingerprintCode(f.rel, bytes)); }
      catch { files.push({ path: f.rel, bytes: bytes.length, exact: sha256(bytes), normalized: sha256(bytes), nodes: 0, units: [], shingles: [] }); }   // pathological input (e.g. extreme nesting): hashes only, never a crash
    }
    else if (ASSET_EXT.test(f.rel)) assets.push(fingerprintAsset(f.rel, readBytes(f.abs)));
  }
  return { schema: FP_SCHEMA, projectId, files, assets };
}
