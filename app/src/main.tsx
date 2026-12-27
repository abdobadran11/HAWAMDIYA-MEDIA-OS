import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App';
import { registerPwa } from './pwa';

const root = createRoot(document.getElementById('root')!);
if (import.meta.env.VITE_STABLE_BACKEND === 'enabled') {
  void import('./data/team').then(({ startTeam }) => startTeam(import.meta.env.VITE_SUPABASE_URL, import.meta.env.VITE_SUPABASE_ANON_KEY))
    .then((team) => root.render(<StrictMode><App instance={{ store: team.store, act: team.act, team }} /></StrictMode>));
} else root.render(<StrictMode><App /></StrictMode>);
registerPwa();
