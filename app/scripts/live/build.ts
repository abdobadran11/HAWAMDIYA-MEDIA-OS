import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { livePages, renderPage, siteAddress, sitemap, type LiveData } from './pages';

const OUT = 'dist-live';
const VIEWS = { content: 'public_content', units: 'public_units', episodes: 'public_podcast' } as const;

interface LiveConfig { siteUrl: string; supabaseUrl: string; publishableKey: string; googleSiteVerification?: string; /** the sign-in client at Google: its page then names this site instead of the database server */ googleClientId?: string; /** projects this site must never use */ blockedProjects?: string[] }
const file = JSON.parse(readFileSync('live.config.json', 'utf8')) as LiveConfig;
const config = { ...file, siteUrl: process.env.LIVE_SITE_URL ?? (file.siteUrl && siteAddress(file.siteUrl, process.env.GITHUB_REPOSITORY)), supabaseUrl: process.env.LIVE_SUPABASE_URL ?? file.supabaseUrl, publishableKey: process.env.LIVE_PUBLISHABLE_KEY ?? file.publishableKey };

async function rows(view: string): Promise<Record<string, unknown>[]> {
  const response = await fetch(`${config.supabaseUrl}/rest/v1/${view}?select=*&limit=1000`, { headers: { apikey: config.publishableKey, authorization: `Bearer ${config.publishableKey}` } });
  if (!response.ok) throw new Error(`${view}: HTTP ${response.status}`);
  return response.json() as Promise<Record<string, unknown>[]>;
}

async function main() {
  if (!config.supabaseUrl || !config.publishableKey) { console.log('live build skipped: live.config.json has no database yet'); return; }
  if (config.blockedProjects?.some((ref) => config.supabaseUrl.includes(ref))) throw new Error('this site must not use that project (blockedProjects in live.config.json)');
  if (/service_role|sb_secret_/.test(config.publishableKey) || (config.publishableKey.split('.')[1] && /"role":"service_role"/.test(Buffer.from(config.publishableKey.split('.')[1]!, 'base64url').toString()))) throw new Error('live.config.json must hold the publishable key, never a secret one');
  const [content, units, episodes] = await Promise.all([rows(VIEWS.content), rows(VIEWS.units), rows(VIEWS.episodes)]);
  execFileSync('npx', ['vite', 'build', '--mode', 'team', '--outDir', OUT, '--emptyOutDir'], { stdio: 'inherit', env: { ...process.env, APP_BASE: new URL(config.siteUrl).pathname, VITE_STABLE_BACKEND: 'enabled', VITE_SUPABASE_URL: config.supabaseUrl, VITE_SUPABASE_ANON_KEY: config.publishableKey, VITE_SITE_URL: config.siteUrl, VITE_GOOGLE_CLIENT_ID: config.googleClientId ?? '' } });
  const data: LiveData = { content, units, episodes }; const shell = readFileSync(join(OUT, 'index.html'), 'utf8');
  const pages = livePages(data, { siteUrl: config.siteUrl, mediaBase: `${config.supabaseUrl}/storage/v1/object/public/site-media/` });
  for (const page of pages) { const target = join(OUT, page.path, 'index.html'); mkdirSync(dirname(target), { recursive: true }); writeFileSync(target, renderPage(shell, page, config.siteUrl, config.googleSiteVerification)); }
  writeFileSync(join(OUT, 'sitemap.xml'), sitemap(pages, config.siteUrl));
  console.log(`live build: ${pages.length} pages`);
}
await main();
