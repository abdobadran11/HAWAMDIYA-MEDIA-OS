// Prints the settings of the local stack: API keys signed with the secret generated for this run.
import { createHmac } from 'node:crypto';
const [secret, pw] = process.argv.slice(2);
const b = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const key = (role) => { const h = `${b({ alg: 'HS256', typ: 'JWT' })}.${b({ role, iss: 'local', iat: 1700000000, exp: 4000000000 })}`; return `${h}.${createHmac('sha256', secret).update(h).digest('base64url')}`; };
console.log(`SUPABASE_URL=http://127.0.0.1:54321\nSUPABASE_ANON_KEY=${key('anon')}\nSUPABASE_SERVICE_KEY=${key('service_role')}\nDB_URL=postgres://postgres:${pw}@127.0.0.1:54322/postgres`);
