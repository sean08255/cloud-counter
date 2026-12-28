// Runs a shop's first days through the real server code, on Node's SQLite and on Cloudflare's D1.
import type { D1Database } from '@cloudflare/workers-types';
import { readFileSync } from 'node:fs';
import { getPlatformProxy } from 'wrangler';
import { createApp } from '../server/app.ts';
import { fromD1, type Db, type Stmt } from '../server/db.ts';
import { openSqlite } from '../server/db-node.ts';
import type { Product, Report, Sale } from '../shared/types.ts';

const schema = readFileSync(new URL('../migrations/0001_init.sql', import.meta.url), 'utf8').replace(/--.*$/gm, '');
const tables = schema.split(';').map((s) => s.trim()).filter(Boolean).map((s): Stmt => [s]);
const P1 = 'a'.repeat(64), P2 = 'b'.repeat(64), P3 = 'c'.repeat(64);
let failed = 0, passed = 0;

async function run(engine: string, db: Db) {
  const is = (name: string, got: unknown, want: unknown) => {
    const ok = JSON.stringify(got) === JSON.stringify(want);
    if (ok) passed++; else { failed++; console.log('FAIL', engine, name, 'got', JSON.stringify(got), 'want', JSON.stringify(want)); }
  };
  await db.batch(tables);
  let clock = Date.UTC(2026, 11, 28, 2);
  const app = createApp({ db, setupCode: 'open-sesame', now: () => clock });
  const person = () => {
    let cookie = '';
    return async (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => {
      const r = await app.request(`http://shop.test/api${path}`, { method, headers: { cookie, 'content-type': 'application/json', ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
      const set = r.headers.get('set-cookie'); if (set) cookie = set.split(';')[0]!;
      return { status: r.status, set, body: await r.json() as any };
    };
  };
  const ana = person(), ben = person(), stranger = person();
  const setup = { code: 'open-sesame', shopName: 'Test Shop', name: 'Ana', username: 'Ana', proof: P1 };

  is('a stranger cannot claim the shop', (await stranger('POST', '/setup', { ...setup, code: 'guess' })).status, 403);
  const first = await ana('POST', '/setup', setup);
  is('the owner sets up the shop', [first.status, /HttpOnly/i.test(first.set!), /Secure/i.test(first.set!), /SameSite=Strict/i.test(first.set!)], [200, true, true, true]);
  is('setup works only once', (await stranger('POST', '/setup', setup)).status, 409);
  is('nothing opens without a login', await Promise.all(['/products', '/sales', '/reports?from=2026-01-01&to=2026-12-31', '/users'].map(async (p) => (await stranger('GET', p)).status)), [401, 401, 401, 401]);
  is('another website cannot send orders', (await ana('POST', '/products', {}, { origin: 'https://evil.test' })).status, 403);

  const variant = { flavor: 'Mango', nicotine: 30, price: 35000, cost: 20000, lowAt: 3, stock: 10 };
  is('owner adds a product', (await ana('POST', '/products', { name: 'Pod', brand: 'Demo', category: 'pod', variants: [variant, { ...variant, flavor: 'Grape', nicotine: 2.5, stock: 1 }] })).status, 200);
  is('bad prices are refused', await Promise.all([0, -5, 1.5, '100', null].map(async (price) => (await ana('POST', '/products', { name: 'X', category: 'pod', variants: [{ ...variant, price }] })).status)), [400, 400, 400, 400, 400]);
  is('owner adds a cashier', (await ana('POST', '/users', { name: 'Ben', username: 'ben', role: 'cashier', proof: P2 })).status, 200);
  is('usernames are unique in any case', (await ana('POST', '/users', { name: 'B', username: 'BEN', role: 'cashier', proof: P2 })).status, 409);
  is('cashier logs in', (await ben('POST', '/login', { username: 'Ben', proof: P2 })).status, 200);

  const shelf = async (who = ana) => (await who('GET', '/products')).body as Product[];
  const [pod] = await shelf(), grape = pod!.variants[0]!, mango = pod!.variants[1]!;
  is('cashier never sees cost', (await shelf(ben))[0]!.variants.some((v) => 'cost' in v), false);
  is('owner pages are closed to cashiers', await Promise.all([ben('GET', '/reports?from=2026-01-01&to=2026-12-31'), ben('GET', '/users'), ben('GET', '/stock/moves'), ben('POST', '/stock', {}), ben('POST', '/products', {}), ben('PUT', '/shop', {}), ben('DELETE', `/products/${pod!.id}`)].map(async (r) => (await r).status)), Array(7).fill(403));

  const cart = (key: string, more = {}) => ({ key, items: [{ variantId: mango.id, qty: 2 }], total: 70000, method: 'cash', tendered: 100000, ageChecked: true, ...more });
  const sale = (await ben('POST', '/sales', cart('k1'))).body as Sale;
  is('cashier makes a sale', [sale.number, sale.total, sale.tendered, sale.cashier, sale.day, sale.items], [1, 70000, 100000, 'Ben', '2026-12-28', [{ variantId: mango.id, label: 'Pod, Mango 30mg', qty: 2, price: 35000 }]]);
  is('a retry returns the same sale', (await ben('POST', '/sales', cart('k1'))).body.id, sale.id);
  const refused = async (body: object) => { const r = await ben('POST', '/sales', body); return [r.status, r.body.error]; };
  is('no age check', await refused(cart('x', { ageChecked: false })), [400, 'Check that the customer is 18 or older first.']);
  is('not enough cash', await refused(cart('x', { tendered: 69999 })), [400, 'The cash received is less than the total.']);
  is('old price', await refused(cart('x', { total: 60000 })), [409, 'A price changed while you were selling. Check the new total.']);
  is('too many', await refused(cart('x', { items: [{ variantId: grape.id, qty: 2 }] })), [409, 'Only 1 left of Pod, Grape 2.5mg.']);
  is('split lines cannot dodge the stock rule', await refused(cart('x', { items: [{ variantId: grape.id, qty: 1 }, { variantId: grape.id, qty: 1 }] })), [409, 'Only 1 left of Pod, Grape 2.5mg.']);
  is('discount above the total', (await refused(cart('x', { discount: 70001, total: -1 })))[0], 400);
  const race = await Promise.all(['r1', 'r2'].map((key) => ben('POST', '/sales', { ...cart(key), items: [{ variantId: grape.id, qty: 1 }], total: 35000 })));
  is('last item sells once', race.map((r) => r.status).sort(), [200, 409]);
  const twice = await Promise.all([1, 2].map(() => ben('POST', '/sales', cart('dbl', { discount: 5000, total: 65000, method: 'gcash', reference: '0012' }))));
  is('double tap makes one sale', [twice[0]!.body.id === twice[1]!.body.id, twice[0]!.body.tendered], [true, 65000]);

  const stocks = async () => (await shelf())[0]!.variants.map((v) => v.stock);
  is('stock after selling', await stocks(), [0, 6]);
  is('cashier cannot void', (await ben('POST', `/sales/${sale.id}/void`)).status, 403);
  await Promise.all([ana('POST', `/sales/${sale.id}/void`), ana('POST', `/sales/${sale.id}/void`)]);
  is('a void returns stock once', await stocks(), [0, 8]);
  const move = async (kind: string, qty: number) => (await ana('POST', '/stock', { variantId: mango.id, kind, qty, note: 'n' })).status;
  is('delivery, damage and count', [await move('delivery', 12), await move('damaged', 3), await move('count', 15), await stocks()], [200, 200, 200, [0, 15]]);
  is('cannot damage more than there is', [await move('damaged', 16), await stocks()], [409, [0, 15]]);
  is('every stock change is on record', await db.all('SELECT v.id FROM variants v WHERE v.stock <> (SELECT COALESCE(SUM(qty), 0) FROM stock_moves WHERE variant_id = v.id)'), []);

  clock = Date.UTC(2026, 11, 28, 16, 30);
  await ben('POST', '/sales', cart('late'));
  is('after midnight in Manila is the next day', [((await ben('GET', '/sales')).body as Sale[]).length, ((await ben('GET', '/sales?day=2026-12-28')).body as Sale[]).length], [1, 3]);
  const report = (await ana('GET', '/reports?from=2026-12-28&to=2026-12-29')).body as Report;
  is('report leaves out voids and counts discounts', report.days, [{ day: '2026-12-28', sales: 2, total: 100000, profit: 40000 }, { day: '2026-12-29', sales: 1, total: 70000, profit: 30000 }]);
  is('payments, best seller and stock value', [report.methods.map((m) => [m.method, m.total]), report.top[0]!.qty, report.stockValue], [[['cash', 105000], ['gcash', 65000]], 4, 13 * 20000]);

  is('editing keeps stock and drops a flavor', [(await ana('PUT', `/products/${pod!.id}`, { name: 'Pod X', brand: '', category: 'pod', variants: [{ ...mango, price: 40000, stock: 999 }] })).status, (await shelf())[0]!.variants.map((v) => [v.price, v.stock])], [200, [[40000, 13]]]);
  is('old sales keep their names and prices', ((await ana('GET', '/sales?day=2026-12-28')).body as Sale[]).at(-1)!.items[0], { variantId: mango.id, label: 'Pod, Mango 30mg', qty: 2, price: 35000 });

  const benId = (await ana('GET', '/users')).body.find((u: any) => u.username === 'ben').id, anaId = (await ana('GET', '/users')).body.find((u: any) => u.username === 'ana').id;
  await ana('PUT', `/users/${benId}`, { proof: P3 });
  is('a new password signs the cashier out', [(await ben('GET', '/products')).status, (await ben('POST', '/login', { username: 'ben', proof: P2 })).status, (await ben('POST', '/login', { username: 'ben', proof: P3 })).status], [401, 401, 200]);
  await ana('PUT', `/users/${benId}`, { active: false });
  is('a turned-off cashier is out', [(await ben('GET', '/products')).status, (await ben('POST', '/login', { username: 'ben', proof: P3 })).status], [401, 401]);
  is('the owner cannot lock themselves out', (await ana('PUT', `/users/${anaId}`, { active: false })).status, 400);
  const guesses: number[] = []; for (let i = 0; i < 9; i++) guesses.push((await stranger('POST', '/login', { username: 'ana', proof: P3 })).status);
  is('guessing passwords gets locked', guesses, [...Array(8).fill(401), 429]);
  clock += 6 * 60_000;
  is('the lock ends after 5 minutes', (await stranger('POST', '/login', { username: 'ana', proof: P1 })).status, 200);
  is('logging out works', [(await ana('POST', '/logout')).status, (await ana('GET', '/products')).status], [200, 401]);
  clock += 8 * 24 * 3600_000;
  is('logins end after a week', (await stranger('GET', '/products')).status, 401);
}

await run('Node', openSqlite(':memory:'));
const proxy = await getPlatformProxy<{ DB: D1Database }>({ persist: false });
try { await run('Cloudflare', fromD1(proxy.env.DB)); } finally { await proxy.dispose(); }
console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
