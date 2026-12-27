import ts from 'typescript';
import { transform as esbuild } from 'esbuild';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, sep } from 'node:path';
import { walk } from '../../scripts/ip/util.ts';

/** Synthetic, isolated copies of a reference project, each simulating one way someone might disguise a copy. Everything happens in temp dirs. */
const CODE = /\.(tsx?|jsx?)$/i;
export const temp = (label: string) => mkdtempSync(join(tmpdir(), `hmos-ip-${label}-`));
export const clean = (...dirs: string[]) => dirs.forEach((d) => rmSync(d, { recursive: true, force: true }));
export function copyProject(from: string, extraAssets?: string): string {
  const to = temp('copy');
  cpSync(from, to, { recursive: true, filter: (s) => !relative(from, s).split(sep).some((seg) => seg === 'node_modules' || seg === '.git') });
  if (extraAssets && existsSync(extraAssets)) cpSync(extraAssets, join(to, 'assets'), { recursive: true });
  return to;
}
const codeFiles = (dir: string) => walk(dir).filter((f) => CODE.test(f.rel) && !/\.d\.ts$/.test(f.rel));
const kindOf = (p: string) => (/\.tsx$/i.test(p) ? ts.ScriptKind.TSX : /\.jsx$/i.test(p) ? ts.ScriptKind.JSX : ts.ScriptKind.TS);
const rewrite = (dir: string, fn: (text: string, rel: string) => string) => { for (const f of codeFiles(dir)) writeFileSync(f.abs, fn(readFileSync(f.abs, 'utf8'), f.rel)); };

function printWith(text: string, rel: string, factory: (ctx: ts.TransformationContext) => ts.Transformer<ts.SourceFile>, removeComments = true): string {
  const sf = ts.createSourceFile(rel, text, ts.ScriptTarget.Latest, true, kindOf(rel));
  const res = ts.transform(sf, [factory]);
  const out = ts.createPrinter({ removeComments }).printFile(res.transformed[0]);
  res.dispose();
  return out;
}

/** 1. project renamed (visible names, titles, brand strings). */
export function renameProject(dir: string) { rewrite(dir, (t) => t.replace(/HAWAMDIYA|Hawamdiya|hawamdiya|حماة الوطن|الحوامدية/g, 'ACME')); }
/** 2. logo and colours replaced. */
export function rebrand(dir: string) {
  for (const f of walk(dir)) {
    if (/\.(png|jpe?g|webp|ico)$/i.test(f.rel)) writeFileSync(f.abs, Buffer.from(`changed-${f.rel}`));
    else if (/\.svg$/i.test(f.rel)) writeFileSync(f.abs, `<svg xmlns="http://www.w3.org/2000/svg"><circle r="5" fill="#123456"/></svg>`);
    else if (/\.css$/i.test(f.rel)) writeFileSync(f.abs, readFileSync(f.abs, 'utf8').replace(/#[0-9a-fA-F]{6}\b/g, '#0a7a4b').replace(/\d+ \d+ \d+/g, '10 120 75'));
  }
}
/** 3. every identifier renamed consistently, comments removed, files renamed and moved. */
export function renameIdentifiers(dir: string) {
  const names = new Map<string, string>(); const keep = new Set(['React', 'default', 'undefined', 'constructor', 'length', 'prototype']);
  rewrite(dir, (t, rel) => printWith(t, rel, (ctx) => (sf) => ts.visitNode(sf, function visit(n: ts.Node): ts.Node {
    if (ts.isIdentifier(n) && !keep.has(n.text) && !(n.parent && ts.isMetaProperty(n.parent))) {
      if (!names.has(n.text)) names.set(n.text, `_${names.size.toString(36)}`);
      return ctx.factory.createIdentifier(names.get(n.text)!);
    }
    return ts.visitEachChild(n, visit, ctx);
  }) as ts.SourceFile));
  codeFiles(dir).forEach((f, i) => { const to = join(dirname(f.abs), `m${i}${f.rel.endsWith('x') ? '.tsx' : '.ts'}`); renameSync(f.abs, to); });
}
/** 4. comments deleted (and formatting regenerated). */
export function stripComments(dir: string) { rewrite(dir, (t, rel) => printWith(t, rel, () => (sf) => sf)); }
/** 5. files reordered/moved: directory structure flattened and names scrambled; contents untouched. */
export function reorderFiles(dir: string) {
  const out = join(dir, 'x'); mkdirSync(out, { recursive: true });
  codeFiles(dir).reverse().forEach((f, i) => renameSync(f.abs, join(out, `${String(1000 - i)}_${f.rel.split('/').pop()}`)));
}
/** 6. restructured: every top-level function becomes an arrow constant, template strings become concatenations, `??` becomes a conditional. */
export function restructure(dir: string) {
  rewrite(dir, (t, rel) => printWith(t, rel, (ctx) => (sf) => ts.visitNode(sf, function visit(n: ts.Node): ts.Node {
    const f = ctx.factory;
    if (ts.isFunctionDeclaration(n) && n.body && n.name && !n.asteriskToken) {
      const arrow = f.createArrowFunction(ts.getModifiers(n)?.filter((m) => m.kind === ts.SyntaxKind.AsyncKeyword), n.typeParameters, n.parameters, undefined, f.createToken(ts.SyntaxKind.EqualsGreaterThanToken), ts.visitEachChild(n.body, visit, ctx) as ts.Block);
      const mods = ts.getModifiers(n)?.filter((m) => m.kind !== ts.SyntaxKind.AsyncKeyword);
      return f.createVariableStatement(mods, f.createVariableDeclarationList([f.createVariableDeclaration(n.name, undefined, undefined, arrow)], ts.NodeFlags.Const));
    }
    if (ts.isBinaryExpression(n) && n.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken) {
      const l = ts.visitNode(n.left, visit) as ts.Expression; const r = ts.visitNode(n.right, visit) as ts.Expression;
      return f.createParenthesizedExpression(f.createConditionalExpression(f.createBinaryExpression(l, ts.SyntaxKind.ExclamationEqualsEqualsToken, f.createNull()), undefined, l, undefined, r));
    }
    return ts.visitEachChild(n, visit, ctx);
  }) as ts.SourceFile));
}
/** 7a. syntax-minified, JSX kept. 7b. fully minified and compiled (JSX → calls, types erased, names mangled). */
export async function minify(dir: string, compileJsx: boolean, target = 'es2022') {
  for (const f of codeFiles(dir)) {
    const r = await esbuild(readFileSync(f.abs, 'utf8'), { loader: /\.tsx$/.test(f.rel) ? 'tsx' : /\.ts$/.test(f.rel) ? 'ts' : 'jsx', minify: true, jsx: compileJsx ? 'automatic' : 'preserve', target });
    writeFileSync(f.abs, r.code);
  }
}
/** 8. part of the UI replaced: every Nth page/component file swapped for unrelated code. */
export function replaceFraction(dir: string, replacementDir: string, every: number) {
  const repl = codeFiles(replacementDir); let k = 0;
  codeFiles(dir).forEach((f, i) => { if (i % every === 0 && repl.length) { writeFileSync(f.abs, readFileSync(repl[k++ % repl.length].abs)); } });
}
/** 9. simulated "AI-style" rewrite (NOT a real AI): rename + arrow conversion + conditional rewrites + comments dropped. */
export function simulatedRewrite(dir: string) { restructure(dir); renameIdentifiers(dir); }
/** 10. fingerprints removed: manifest/signature and every watermark token deleted. */
export function removeMarks(dir: string) {
  for (const f of walk(dir)) {
    if (/release-manifest/.test(f.rel)) rmSync(f.abs);
    else if (CODE.test(f.rel)) writeFileSync(f.abs, readFileSync(f.abs, 'utf8').replace(/\n;'wm:[0-9a-f]{16}';\n\/\* wm:[0-9a-f]{16} \*\/\n/g, '\n'));
  }
}
/** 11. a slice of the reference merged into an unrelated project. */
export function mergeInto(host: string, reference: string, fraction: number) {
  const files = codeFiles(reference); const n = Math.floor(files.length * fraction);
  mkdirSync(join(host, 'vendor-copy'), { recursive: true });
  files.slice(0, n).forEach((f, i) => writeFileSync(join(host, 'vendor-copy', `c${i}.${f.rel.split('.').pop()}`), readFileSync(f.abs)));
}
export const fileCount = (dir: string) => walk(dir).length;
export const exists = (p: string) => existsSync(p) && statSync(p).size >= 0;
export { readdirSync };

/** 12. junk insertion: inert statements sprinkled through every block and file (a classic way to break similarity windows). `every` = one junk statement per N statements. */
export function injectJunk(dir: string, every: number) {
  let n = 0;
  const junk = (f: ts.NodeFactory): ts.Statement => {
    n++;
    const forms = [() => f.createVariableStatement(undefined, f.createVariableDeclarationList([f.createVariableDeclaration(`_j${n}`, undefined, undefined, f.createNumericLiteral(n))], ts.NodeFlags.Const)),
      () => f.createExpressionStatement(f.createVoidExpression(f.createNumericLiteral(0))),
      () => f.createIfStatement(f.createFalse(), f.createBlock([f.createExpressionStatement(f.createCallExpression(f.createIdentifier('_noop'), undefined, []))]))];
    return forms[n % forms.length]();
  };
  rewrite(dir, (t, rel) => printWith(t, rel, (ctx) => (sf) => ts.visitNode(sf, function visit(node: ts.Node): ts.Node {
    const f = ctx.factory;
    const visited = ts.visitEachChild(node, visit, ctx);
    if (ts.isBlock(visited) && visited.statements.length > 0) {
      const out: ts.Statement[] = [];
      visited.statements.forEach((st, i) => { out.push(st); if ((i + 1) % every === 0 && !ts.isReturnStatement(st)) out.push(junk(f)); });
      return f.updateBlock(visited, out);
    }
    return visited;
  }) as ts.SourceFile));
}
/** 13. string-table obfuscation: string literals in expression position replaced by lookups in a per-file array (typical obfuscator behaviour). */
export function stringTable(dir: string) {
  rewrite(dir, (t, rel) => {
    const table: string[] = [];
    const body = printWith(t, rel, (ctx) => (sf) => ts.visitNode(sf, function visit(n: ts.Node): ts.Node {
      const f = ctx.factory;
      if (ts.isStringLiteral(n)) {
        const p = n.parent as ts.Node | undefined;
        const skip = !p || ts.isImportDeclaration(p) || ts.isExportDeclaration(p) || ts.isJsxAttribute(p) || ts.isLiteralTypeNode(p) || ts.isPropertyAssignment(p) && p.name === n || ts.isExternalModuleReference(p) || ts.isCaseClause(p) || ts.isModuleDeclaration(p) || ts.isPropertySignature(p) || ts.isEnumMember(p) || ts.isImportTypeNode(p) || ts.isExpressionStatement(p);
        if (!skip) { table.push(n.text); return f.createElementAccessExpression(f.createIdentifier('__s'), f.createNumericLiteral(table.length - 1)); }
      }
      return ts.visitEachChild(n, visit, ctx);
    }) as ts.SourceFile);
    return table.length ? `const __s: string[] = ${JSON.stringify(table)};\n${body}` : body;
  });
}
/** 14. heavier "AI-style" rewrite (still NOT a real AI): structure rewrites + renames + junk + comments dropped + files scrambled. */
export function heavyRewrite(dir: string) { restructure(dir); renameIdentifiers(dir); injectJunk(dir, 3); reorderFiles(dir); }
/** 15. a deterministic slice of files: only files at positions where `i % every === 0` are kept (the rest deleted), i.e. a PARTIAL copy. */
export function keepFraction(dir: string, every: number) { codeFiles(dir).forEach((f, i) => { if (i % every !== 0) rmSync(f.abs); }); }
export const writeFile = (path: string, text: string) => { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, text); };

/** Copies selected files (paths relative to `from`) into `host/vendor-part/` under neutral names: a small part of a project pasted into another one. */
export function copyFilesInto(host: string, from: string, rels: string[]) {
  mkdirSync(join(host, 'vendor-part'), { recursive: true });
  rels.forEach((r, i) => { const abs = join(from, r); if (!existsSync(abs)) throw new Error(`fixture missing: ${r}`); writeFileSync(join(host, 'vendor-part', `p${i}.${r.split('.').pop()}`), readFileSync(abs)); });
}

/** Copies every code file found under `fromDir` (whatever the disguise renamed them to) into `host/vendor-part/`. */
export function copyCodeInto(host: string, fromDir: string) {
  mkdirSync(join(host, 'vendor-part'), { recursive: true });
  const first = readdirSync(join(host, 'vendor-part')).length;   // a second package is added to the first, never written over it
  codeFiles(fromDir).forEach((f, i) => writeFileSync(join(host, 'vendor-part', `q${first + i}.${f.rel.split('.').pop()}`), readFileSync(f.abs)));
}
