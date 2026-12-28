// Two cashiers sell the last item at the same moment. Exactly one sale may go through.
import { readFileSync } from 'node:fs';
import type { D1Database } from '@cloudflare/workers-types';
import { getPlatformProxy } from 'wrangler';
import { fromD1, type Db, type Stmt } from '../server/db.ts';
import { openSqlite } from '../server/db-node.ts';

const schema = readFileSync(new URL('../migrations/0001_init.sql', import.meta.url), 'utf8').replace(/--.*$/gm, '');
const tables = schema.split(';').map((s) => s.trim()).filter(Boolean).map((s): Stmt => [s]);
let failed = 0;
const check = (name: string, ok: boolean, extra: unknown = '') => { if (!ok) failed++; console.log(ok ? 'ok  ' : 'FAIL', name, extra); };

async function run(name: string, db: Db) {
  await db.batch(tables);
  await db.batch([
    ["INSERT INTO shop (id, name) VALUES (1, 'Test')"],
    ["INSERT INTO users VALUES ('u', 'Ana', 'ana', 'cashier', 'x', 'x', 1)"],
    ["INSERT INTO products (id, name, category) VALUES ('p', 'Pod', 'pod')"],
    ["INSERT INTO variants (id, product_id, price, cost, stock) VALUES ('a', 'p', 35000, 20000, 1), ('b', 'p', 10000, 5000, 9)"],
  ]);
  const sell = (key: string, age = 1) => db.batch([
    ["UPDATE variants SET stock = stock - 2 WHERE id = 'b'"],
    ["UPDATE variants SET stock = stock - 1 WHERE id = 'a'"],
    [`INSERT INTO sales (id, number, user_id, subtotal, total, method, tendered, age_checked, day, created_at, checkout_key)
      SELECT ?, COALESCE(MAX(number), 0) + 1, 'u', 55000, 55000, 'cash', 60000, ?, '2026-12-28', 0, ? FROM sales WHERE true`, key, age, key],
  ]);
  const both = await Promise.allSettled([sell('k1'), sell('k2')]);
  const stock = async () => (await db.all<{ stock: number }>("SELECT stock FROM variants ORDER BY id")).map((r) => r.stock).join();
  const sales = async () => (await db.first<{ n: number }>('SELECT COUNT(*) n FROM sales'))!.n;
  const error = String((both.find((r) => r.status === 'rejected') as PromiseRejectedResult)?.reason?.message);
  check(`${name}: exactly one sale goes through`, both.filter((r) => r.status === 'fulfilled').length === 1 && await sales() === 1);
  check(`${name}: the refused sale changes nothing else`, await stock() === '0,7', await stock());
  check(`${name}: the error names the stock rule`, error.includes('enough_stock'), error);
  await db.batch([["UPDATE variants SET stock = 5 WHERE id = 'a'"]]);
  const again = await sell('k1').then(() => 'sold', (e) => String(e.message));
  check(`${name}: a double tap does not sell twice`, again !== 'sold' && await stock() === '5,7' && await sales() === 1, again);
  const noId = await sell('k3', 0).then(() => 'sold', (e) => String(e.message));
  check(`${name}: no age check, no sale`, noId.includes('age_check') && await stock() === '5,7');
}

await run('Node', openSqlite(':memory:'));
const proxy = await getPlatformProxy<{ DB: D1Database }>({ persist: false });
try { await run('Cloudflare', fromD1(proxy.env.DB)); } finally { await proxy.dispose(); }
process.exit(failed ? 1 : 0);
