/**
 * Signing in with Google straight from this site: Google sends the person back here, not through the database server, so its page
 * names this site. Google answers in the address fragment with a signed token that the server then verifies.
 */
const TRIP = 'hmos.google';
interface Trip { state: string; nonce: string }
export interface GoogleAnswer { token: string; nonce: string }

const hex = (bytes: Uint8Array) => [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
const random = () => hex(crypto.getRandomValues(new Uint8Array(32)));
const sha256 = async (s: string) => hex(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))));

/** The address of Google's page for one attempt; only this browser tab can complete it. */
export async function googleAddress(clientId: string, site: string): Promise<string> {
  const trip: Trip = { state: random(), nonce: random() };
  sessionStorage.setItem(TRIP, JSON.stringify(trip));
  const query = new URLSearchParams({
    client_id: clientId, redirect_uri: new URL('./', site).href, response_type: 'id_token', scope: 'openid email profile',
    state: trip.state, nonce: await sha256(trip.nonce), prompt: 'select_account',
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${query}`;
}

/** Reads and clears Google's answer. `null`: this page load is not a return from Google. No `token`: refused, abandoned or not ours. */
export function takeGoogleAnswer(): GoogleAnswer | { token: null } | null {
  const answer = new URLSearchParams(location.hash.startsWith('#/') ? '' : location.hash.slice(1));
  const answered = answer.has('id_token') || (answer.has('error') && answer.has('state'));
  const kept = sessionStorage.getItem(TRIP);
  if (!answered && !kept?.startsWith('{')) return null;
  sessionStorage.removeItem(TRIP);
  if (!answered) return null;
  history.replaceState(null, '', location.pathname + location.search);
  const trip = kept?.startsWith('{') ? JSON.parse(kept) as Trip : null; const token = answer.get('id_token');
  return trip && token && answer.get('state') === trip.state ? { token, nonce: trip.nonce } : { token: null };
}
