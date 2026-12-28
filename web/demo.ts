import initSqlJs from 'sql.js';
import wasm from 'sql.js/dist/sql-wasm-browser.wasm?url';
import schema from '../migrations/0001_init.sql?raw';
import { createApp } from '../server/app.ts';
import type { Db, Stmt } from '../server/db.ts';
import type { Category, Role } from '../shared/types.ts';
import { today, variantName } from './format.ts';

let who: Role = 'owner';
export const actAs = (role: Role) => { who = role; };

// Made-up products. [name, brand, category, price, cost, low at, [flavor or color, nicotine, stock now, how often it sells]]
const SHELF: [string, string, Category, number, number, number, [string, number | null, number, number][]][] = [
  ['Nimbus 8000', 'Nimbus', 'disposable', 450, 310, 8, [['Arctic', 30, 34, 9], ['Sunset', 30, 21, 8], ['Violet', 30, 6, 7], ['Ember', 30, 27, 5], ['Meadow', 30, 0, 6]]],
  ['Drift Pod', 'Drift', 'pod', 280, 175, 10, [['Menthol', 30, 42, 9], ['Tide', 30, 30, 6], ['Classic Tobacco', 30, 9, 5], ['Rose', 30, 25, 4]]],
  ['Stratus Salt 30ml', 'Stratus', 'juice', 320, 190, 6, [['Arctic', 30, 18, 5], ['Honey', 30, 14, 4], ['Classic Tobacco', 50, 11, 3], ['Night', 50, 4, 3]]],
  ['Stratus Freebase 60ml', 'Stratus', 'juice', 380, 230, 5, [['Menthol', 3, 12, 2], ['Amber', 3, 9, 2], ['Tide', 6, 7, 1]]],
  ['Drift Mini Kit', 'Drift', 'device', 850, 590, 3, [['Black', null, 9, 2], ['Silver', null, 7, 2], ['Pink', null, 2, 2]]],
  ['Mesh Coil 0.8 ohm', 'Drift', 'parts', 120, 60, 15, [['', null, 48, 4]]],
  ['18650 Battery', 'Voltline', 'parts', 350, 220, 5, [['', null, 16, 1]]],
];

async function start() {
  const SQL = await initSqlJs({ locateFile: () => wasm }), sqlite = new SQL.Database();
  sqlite.run('PRAGMA foreign_keys = ON');
  sqlite.run(schema);
  const run = ([sql, ...params]: Stmt) => {
    const s = sqlite.prepare(sql), rows: unknown[] = [];
    try { s.bind(params); while (s.step()) rows.push(s.getAsObject()); } finally { s.free(); }
    return rows;
  };
  const db: Db = {
    all: async <T>(...s: Stmt) => run(s) as T[],
    first: async <T>(...s: Stmt) => (run(s)[0] as T) ?? null,
    batch: async (stmts) => { sqlite.run('BEGIN'); try { stmts.forEach(run); sqlite.run('COMMIT'); } catch (e) { sqlite.run('ROLLBACK'); throw e; } },
  };
  await db.batch(sample());
  return createApp({ db, demoUser: () => who });
}

/** Six weeks of believable sales, the same every time the demo opens. */
function sample(): Stmt[] {
  let seed = 11;
  const random = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
  const out: Stmt[] = [
    ["INSERT INTO shop VALUES (1, 'Cloud Counter', 'Sample data, not a real shop')"],
    ["INSERT INTO users VALUES ('owner', 'Mara', 'mara', 'owner', '', '', 1), ('cashier', 'Jun', 'jun', 'cashier', '', '', 1)"],
  ];
  const items = SHELF.flatMap(([name, brand, category, price, cost, low, variants], p) => {
    out.push(['INSERT INTO products (id, name, brand, category) VALUES (?, ?, ?, ?)', `p${p}`, name, brand, category]);
    return variants.map(([flavor, nicotine, stock, pull], v) => {
      const label = name + (flavor ? `, ${variantName({ flavor, nicotine })}` : '');
      out.push(['INSERT INTO variants (id, product_id, flavor, nicotine_mg, price, cost, stock, low_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', `p${p}v${v}`, `p${p}`, flavor, nicotine, price * 100, cost * 100, stock, low]);
      return { id: `p${p}v${v}`, label, price: price * 100, cost: cost * 100, stock, pull, sold: 0 };
    });
  });
  const pulls = items.reduce((n, i) => n + i.pull, 0);
  const pick = () => { let n = random() * pulls; return items.find((i) => (n -= i.pull) < 0) ?? items[0]!; };
  const moves: Stmt[] = [], opened = Date.now() - 43 * 86400_000;
  let number = 0;
  for (let ago = 42; ago >= 0; ago--) {
    const day = today(ago), midnight = Date.parse(`${day}T00:00:00+08:00`), weekend = [0, 5, 6].includes(new Date(`${day}T12:00:00Z`).getUTCDay());
    const times = Array.from({ length: Math.round((weekend ? 15 : 9) + random() * 6) }, () => midnight + (10 + random() * 11) * 3600_000).sort((a, b) => a - b);
    for (const t of times) {
      if (t > Date.now() - 60_000) continue;
      const cart = new Map<ReturnType<typeof pick>, number>();
      for (let n = random() < .35 ? 2 : 1; n; n--) cart.set(pick(), random() < .18 ? 2 : 1);
      const total = [...cart].reduce((n, [i, qty]) => n + i.price * qty, 0), id = `s${++number}`, r = random(), method = r < .56 ? 'cash' : r < .87 ? 'gcash' : 'maya', by = random() < .8 ? 'cashier' : 'owner';
      out.push(["INSERT INTO sales (id, number, user_id, subtotal, total, method, tendered, reference, age_checked, day, created_at, checkout_key) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)",
        id, number, by, total, total, method, method === 'cash' ? Math.ceil(total / 50000) * 50000 : total, method === 'cash' ? '' : String(1e6 + Math.floor(random() * 9e6)), day, Math.round(t), id]);
      for (const [i, qty] of cart) {
        i.sold += qty;
        out.push(['INSERT INTO sale_items VALUES (?, ?, ?, ?, ?, ?)', id, i.id, i.label, qty, i.price, i.cost]);
        moves.push(["INSERT INTO stock_moves VALUES (?, ?, ?, 'sale', ?, '', ?)", `${id}-${i.id}`, i.id, by, -qty, Math.round(t)]);
      }
    }
  }
  for (const i of items) moves.push(["INSERT INTO stock_moves VALUES (?, ?, 'owner', 'opening', ?, '', ?)", `open-${i.id}`, i.id, i.stock + i.sold, opened]);
  return [...out, ...moves];
}

export const demo = start();
