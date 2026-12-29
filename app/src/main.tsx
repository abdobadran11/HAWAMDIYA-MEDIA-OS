import './storageFallback';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App';
import { registerPwa } from './pwa';

const deepPath = location.hash ? '' : location.pathname.slice(import.meta.env.BASE_URL.length);
if (import.meta.env.BASE_URL.startsWith('/') && deepPath.replace('index.html', '')) history.replaceState(null, '', `${import.meta.env.BASE_URL}#/${deepPath.replace(/\/$/, '')}`);

const root = createRoot(document.getElementById('root')!);
if (import.meta.env.VITE_STABLE_BACKEND === 'enabled') {
  void import('./data/team').then(({ startTeam }) => startTeam(import.meta.env.VITE_SUPABASE_URL, import.meta.env.VITE_SUPABASE_ANON_KEY, import.meta.env.VITE_GOOGLE_CLIENT_ID))
    .then((team) => root.render(<StrictMode><App instance={{ store: team.store, act: team.act, team }} /></StrictMode>))
    .catch(() => { const boot = document.querySelector('.boot'); boot?.classList.add('boot-failed'); boot?.querySelector('p')?.replaceChildren('تعذر فتح الموقع. تأكد من الاتصال بالإنترنت.'); });
} else root.render(<StrictMode><App /></StrictMode>);
registerPwa();
