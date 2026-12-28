import { Hono, type Context, type MiddlewareHandler } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { sha256 } from '../shared/password.ts';
import { ADJUSTMENTS, CATEGORIES, METHODS, ROLES, type Product, type Report, type Sale, type SaleItem, type User, type Variant } from '../shared/types.ts';
import type { Db, Stmt } from './db.ts';

export interface Options {
  db: Db;
  /** Needed once, to create the shop and its owner. */
  setupCode?: string;
  /** The browser demo has no login, so it says who is using it. */
  demoUser?: () => string;
  now?: () => number;
}
type Env = { Variables: { user: User } };

const COOKIE = 'session', WEEK = 7 * 24 * 3600_000, MAX_TRIES = 8, LOCK = 5 * 60_000;

class Problem extends Error {
  status: 400 | 401 | 403 | 404 | 409 | 429;
  constructor(status: Problem['status'], message: string) { super(message); this.status = status; }
}

/* ---------- Checking what the browser sends ---------- */

type Body = Record<string, unknown>;
const read = async (c: Context): Promise<Body> => {
  const body = await c.req.json().catch(() => null);
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Problem(400, 'That request could not be read.');
  return body as Body;
};
const text = (v: unknown, name: string, max: number, needed = true) => {
  const s = typeof v === 'string' ? v.trim() : '';
  if (needed && !s) throw new Problem(400, `${name} is missing.`);
  if (s.length > max) throw new Problem(400, `${name} is too long.`);
  return s;
};
const whole = (v: unknown, name: string, min = 0, max = 100_000_000) => {
  if (typeof v !== 'number' || !Number.isInteger(v) || v < min || v > max) throw new Problem(400, `${name} is not a valid number.`);
  return v;
};
const oneOf = <T extends string>(v: unknown, list: readonly T[], name: string): T => {
  if (!list.includes(v as T)) throw new Problem(400, `${name} is not valid.`);
  return v as T;
};
const list = (v: unknown, name: string, max: number) => {
  if (!Array.isArray(v) || !v.length) throw new Problem(400, `${name} is empty.`);
  if (v.length > max) throw new Problem(400, `${name} has too many lines.`);
  return v as Body[];
};
const day = (v: unknown, name: string) => {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) throw new Problem(400, `${name} is not a valid date.`);
  return v;
};
const username = (v: unknown) => {
  const s = text(v, 'Username', 30).toLowerCase();
  if (!/^[a-z0-9._-]{3,30}$/.test(s)) throw new Problem(400, 'Usernames need 3 to 30 letters, numbers, dots or dashes.');
  return s;
};
const proof = (v: unknown) => {
  if (typeof v !== 'string' || !/^[0-9a-f]{64}$/.test(v)) throw new Problem(400, 'The password could not be read.');
  return v;
};

/* ---------- The app ---------- */

export function createApp({ db, setupCode, demoUser, now = Date.now }: Options) {
  const app = new Hono<Env>().basePath('/api');
  const id = () => crypto.randomUUID();
  // Philippine time has no daylight saving, so a fixed 8 hours is enough.
  const today = (t: number) => new Date(t + 8 * 3600_000).toISOString().slice(0, 10);

  const USER = 'u.id, u.name, u.username, u.role, u.active';
  const asUser = (u: Omit<User, 'active'> & { active: number }): User => ({ ...u, active: !!u.active });
  type UserRow = Parameters<typeof asUser>[0];

  async function whoIs(c: Context): Promise<User | null> {
    if (demoUser) {
      const row = await db.first<UserRow>(`SELECT ${USER} FROM users u WHERE u.id = ?`, demoUser());
      return row && asUser(row);
    }
    const token = getCookie(c, COOKIE);
    if (!token) return null;
    const row = await db.first<UserRow>(
      `SELECT ${USER} FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ? AND u.active = 1`, await sha256(token), now());
    return row && asUser(row);
  }
  async function startSession(c: Context, userId: string) {
    const token = [...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, '0')).join('');
    await db.batch([
      ['DELETE FROM sessions WHERE expires_at < ?', now()],
      ['INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)', await sha256(token), userId, now() + WEEK],
    ]);
    setCookie(c, COOKIE, token, { httpOnly: true, secure: true, sameSite: 'Strict', path: '/', maxAge: WEEK / 1000 });
  }
  const passColumns = async (p: string) => { const salt = id(); return [salt, await sha256(`${salt}:${p}`)] as const; };

  const signedIn: MiddlewareHandler<Env> = async (c, next) => {
    const user = await whoIs(c);
    if (!user) throw new Problem(401, 'Please log in.');
    c.set('user', user);
    await next();
  };
  const owner: MiddlewareHandler<Env> = async (c, next) => {
    if (c.get('user').role !== 'owner') throw new Problem(403, 'Only the owner can do that.');
    await next();
  };

  app.onError((e, c) => {
    if (e instanceof Problem) return c.json({ error: e.message }, e.status);
    console.error(e);
    return c.json({ error: 'Something went wrong. Nothing was saved.' }, 500);
  });
  app.notFound((c) => c.json({ error: 'Not found.' }, 404));
  app.use(async (c, next) => {
    const origin = c.req.header('origin');
    if (c.req.method !== 'GET' && origin && origin !== new URL(c.req.url).origin) throw new Problem(403, 'That request came from another site.');
    await next();
    c.header('Cache-Control', 'no-store');
  });

  /* Logging in */

  app.get('/me', async (c) => {
    const shop = await db.first('SELECT name, address FROM shop');
    return c.json({ shop, user: shop && await whoIs(c), demo: !!demoUser });
  });
  app.post('/setup', async (c) => {
    const b = await read(c);
    if (!setupCode || b.code !== setupCode) throw new Problem(403, 'That setup code is not right.');
    if (await db.first('SELECT id FROM shop')) throw new Problem(409, 'This shop is already set up.');
    const userId = id(), [salt, hash] = await passColumns(proof(b.proof));
    await db.batch([
      ['INSERT INTO shop (id, name, address) VALUES (1, ?, ?)', text(b.shopName, 'Shop name', 60), text(b.address, 'Address', 120, false)],
      ["INSERT INTO users (id, name, username, role, salt, pass_hash) VALUES (?, ?, ?, 'owner', ?, ?)", userId, text(b.name, 'Your name', 40), username(b.username), salt, hash],
    ]);
    await startSession(c, userId);
    return c.json({ ok: true });
  });
  app.post('/login', async (c) => {
    const b = await read(c), sent = proof(b.proof);
    const u = await db.first<{ id: string; salt: string; pass_hash: string; locked_until: number | null }>(
      'SELECT u.id, u.salt, u.pass_hash, t.locked_until FROM users u LEFT JOIN login_tries t ON t.user_id = u.id WHERE u.username = ? AND u.active = 1', username(b.username));
    if (u?.locked_until && u.locked_until > now()) throw new Problem(429, 'Too many wrong tries. Wait 5 minutes, then try again.');
    if (!u || await sha256(`${u.salt}:${sent}`) !== u.pass_hash) {
      if (u) await db.batch([[
        `INSERT INTO login_tries (user_id, count) VALUES (?, 1) ON CONFLICT (user_id) DO UPDATE SET
           locked_until = CASE WHEN count + 1 >= ${MAX_TRIES} THEN ? ELSE 0 END, count = CASE WHEN count + 1 >= ${MAX_TRIES} THEN 0 ELSE count + 1 END`, u.id, now() + LOCK]]);
      throw new Problem(401, 'Wrong username or password.');
    }
    await db.batch([['DELETE FROM login_tries WHERE user_id = ?', u.id]]);
    await startSession(c, u.id);
    return c.json({ ok: true });
  });
  app.post('/logout', async (c) => {
    const token = getCookie(c, COOKIE);
    if (token) await db.batch([['DELETE FROM sessions WHERE token_hash = ?', await sha256(token)]]);
    deleteCookie(c, COOKIE, { path: '/', secure: true });
    return c.json({ ok: true });
  });

  app.use(signedIn);

  /* Products and stock */

  const LABEL = `p.name || CASE WHEN v.flavor <> '' THEN ', ' || v.flavor ELSE '' END || CASE WHEN v.nicotine_mg IS NOT NULL THEN ' ' || (CASE WHEN v.nicotine_mg = CAST(v.nicotine_mg AS INTEGER) THEN CAST(v.nicotine_mg AS INTEGER) ELSE v.nicotine_mg END) || 'mg' ELSE '' END`;

  app.get('/products', async (c) => {
    const rows = await db.all<Variant & { productId: string; name: string; brand: string; category: Product['category'] }>(
      `SELECT p.id AS productId, p.name, p.brand, p.category, v.id, v.flavor, v.nicotine_mg AS nicotine, v.price, v.cost, v.stock, v.low_at AS lowAt
       FROM products p JOIN variants v ON v.product_id = p.id WHERE p.archived = 0 AND v.archived = 0 ORDER BY p.name COLLATE NOCASE, v.flavor COLLATE NOCASE, v.nicotine_mg`);
    const products = new Map<string, Product>();
    for (const { productId, name, brand, category, cost, ...v } of rows) {
      if (!products.has(productId)) products.set(productId, { id: productId, name, brand, category, variants: [] });
      products.get(productId)!.variants.push(c.get('user').role === 'owner' ? { ...v, cost } : v);
    }
    return c.json([...products.values()]);
  });

  const variantFields = (v: Body) => {
    const n = v.nicotine ?? null;
    if (n !== null && (typeof n !== 'number' || !(n >= 0 && n <= 100))) throw new Problem(400, 'Nicotine strength is not a valid number.');
    return [text(v.flavor, 'Flavor', 60, false), n as number | null, whole(v.price, 'Price', 1), whole(v.cost, 'Cost'), whole(v.lowAt, 'Low-stock level', 0, 100_000)] as const;
  };
  const newVariant = (productId: string, v: Body, userId: string): Stmt[] => {
    const variantId = id(), stock = whole(v.stock ?? 0, 'Stock', 0, 1_000_000);
    return [
      ['INSERT INTO variants (id, product_id, flavor, nicotine_mg, price, cost, low_at, stock) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', variantId, productId, ...variantFields(v), stock],
      ...(stock ? [["INSERT INTO stock_moves (id, variant_id, user_id, kind, qty, created_at) VALUES (?, ?, ?, 'opening', ?, ?)", id(), variantId, userId, stock, now()] as Stmt] : []),
    ];
  };
  const productFields = (b: Body) => [text(b.name, 'Product name', 80), text(b.brand, 'Brand', 60, false), oneOf(b.category, CATEGORIES, 'Category')] as const;

  app.post('/products', owner, async (c) => {
    const b = await read(c), productId = id();
    await db.batch([
      ['INSERT INTO products (id, name, brand, category) VALUES (?, ?, ?, ?)', productId, ...productFields(b)],
      ...list(b.variants, 'The flavor list', 40).flatMap((v) => newVariant(productId, v, c.get('user').id)),
    ]);
    return c.json({ id: productId });
  });
  app.put('/products/:id', owner, async (c) => {
    const productId = c.req.param('id')!, b = await read(c), variants = list(b.variants, 'The flavor list', 40);
    const known = new Set((await db.all<{ id: string }>('SELECT id FROM variants WHERE product_id = ?', productId)).map((v) => v.id));
    if (!known.size) throw new Problem(404, 'That product is gone.');
    const kept = variants.filter((v) => v.id);
    if (kept.some((v) => !known.has(v.id as string))) throw new Problem(400, 'One of those flavors belongs to another product.');
    await db.batch([
      ['UPDATE products SET name = ?, brand = ?, category = ? WHERE id = ?', ...productFields(b), productId],
      ['UPDATE variants SET archived = 1 WHERE product_id = ?', productId],
      // Stock is never changed here. That goes through /stock, so there is always a record of why.
      ...kept.map((v): Stmt => ['UPDATE variants SET flavor = ?, nicotine_mg = ?, price = ?, cost = ?, low_at = ?, archived = 0 WHERE id = ?', ...variantFields(v), v.id as string]),
      ...variants.filter((v) => !v.id).flatMap((v) => newVariant(productId, v, c.get('user').id)),
    ]);
    return c.json({ ok: true });
  });
  app.delete('/products/:id', owner, async (c) => {
    await db.batch([['UPDATE products SET archived = 1 WHERE id = ?', c.req.param('id')!]]);
    return c.json({ ok: true });
  });

  app.post('/stock', owner, async (c) => {
    const b = await read(c), kind = oneOf(b.kind, ADJUSTMENTS, 'The reason'), variantId = text(b.variantId, 'The item', 60);
    const qty = whole(b.qty, 'Quantity', kind === 'count' ? 0 : 1, 1_000_000), note = text(b.note, 'Note', 200, false);
    if (!await db.first('SELECT id FROM variants WHERE id = ?', variantId)) throw new Problem(404, 'That item is gone.');
    const change = kind === 'count' ? '? - stock' : kind === 'delivery' ? '?' : '-?';
    try {
      await db.batch([
        [`INSERT INTO stock_moves (id, variant_id, user_id, kind, qty, note, created_at) SELECT ?, id, ?, ?, ${change}, ?, ? FROM variants WHERE id = ?`, id(), c.get('user').id, kind, qty, note, now(), variantId],
        [`UPDATE variants SET stock = stock + (${change}) WHERE id = ?`, qty, variantId],
      ]);
    } catch (e) {
      if (String(e).includes('enough_stock')) throw new Problem(409, 'There is not that much in stock.');
      throw e;
    }
    return c.json({ ok: true });
  });
  app.get('/stock/moves', owner, async (c) => {
    const variantId = c.req.query('variant') ?? '';
    return c.json(await db.all(
      `SELECT m.id, ${LABEL} AS label, m.kind, m.qty, m.note, u.name AS "by", m.created_at AS createdAt FROM stock_moves m JOIN variants v ON v.id = m.variant_id JOIN products p ON p.id = v.product_id JOIN users u ON u.id = m.user_id
       WHERE (? = '' OR m.variant_id = ?) ORDER BY m.created_at DESC LIMIT 200`, variantId, variantId));
  });

  /* Selling */

  const SALE = `SELECT s.id, s.number, u.name AS cashier, s.subtotal, s.discount, s.total, s.method, s.tendered, s.reference, s.day, s.created_at AS createdAt, s.voided_at AS voidedAt FROM sales s JOIN users u ON u.id = s.user_id`;
  async function withItems(sales: Omit<Sale, 'items'>[], where: string, value: string): Promise<Sale[]> {
    const items = await db.all<SaleItem & { saleId: string }>(
      `SELECT i.sale_id AS saleId, i.variant_id AS variantId, i.label, i.qty, i.price FROM sale_items i JOIN sales s ON s.id = i.sale_id WHERE ${where} ORDER BY i.label`, value);
    return sales.map((s) => ({ ...s, items: items.filter((i) => i.saleId === s.id).map(({ saleId, ...i }) => i) }));
  }
  const saleBy = async (column: 'id' | 'checkout_key', value: string) => {
    const row = await db.first<Omit<Sale, 'items'>>(`${SALE} WHERE s.${column} = ?`, value);
    return row && (await withItems([row], `s.${column} = ?`, value))[0];
  };

  app.post('/sales', async (c) => {
    const b = await read(c), key = text(b.key, 'The checkout key', 60);
    const done = await saleBy('checkout_key', key);
    if (done) return c.json(done);
    if (b.ageChecked !== true) throw new Problem(400, 'Check that the customer is 18 or older first.');

    const wanted = new Map<string, number>();
    for (const line of list(b.items, 'The cart', 50)) {
      const variantId = text(line.variantId, 'The item', 60);
      wanted.set(variantId, (wanted.get(variantId) ?? 0) + whole(line.qty, 'Quantity', 1, 10_000));
    }
    const ids = [...wanted.keys()];
    const load = () => db.all<{ id: string; label: string; price: number; cost: number; stock: number }>(
      `SELECT v.id, ${LABEL} AS label, v.price, v.cost, v.stock FROM variants v JOIN products p ON p.id = v.product_id WHERE v.archived = 0 AND p.archived = 0 AND v.id IN (${ids.map(() => '?').join()})`, ...ids);
    const refuseShort = (rows: Awaited<ReturnType<typeof load>>) => {
      const short = rows.find((r) => r.stock < wanted.get(r.id)!);
      if (short) throw new Problem(409, short.stock ? `Only ${short.stock} left of ${short.label}.` : `${short.label} is sold out.`);
    };
    const items = await load();
    if (items.length !== ids.length) throw new Problem(409, 'An item in the cart is no longer sold. Remove it and try again.');
    refuseShort(items);

    const subtotal = items.reduce((sum, i) => sum + i.price * wanted.get(i.id)!, 0);
    const discount = whole(b.discount ?? 0, 'Discount', 0, subtotal), total = subtotal - discount;
    if (b.total !== total) throw new Problem(409, 'A price changed while you were selling. Check the new total.');
    const method = oneOf(b.method, METHODS, 'Payment');
    const tendered = method === 'cash' ? whole(b.tendered, 'Cash received') : total;
    if (tendered < total) throw new Problem(400, 'The cash received is less than the total.');

    const saleId = id(), t = now(), userId = c.get('user').id;
    try {
      await db.batch([
        ...items.map((i): Stmt => ['UPDATE variants SET stock = stock - ? WHERE id = ?', wanted.get(i.id)!, i.id]),
        [`INSERT INTO sales (id, number, user_id, subtotal, discount, total, method, tendered, reference, age_checked, day, created_at, checkout_key)
          SELECT ?, COALESCE(MAX(number), 0) + 1, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ? FROM sales`,
          saleId, userId, subtotal, discount, total, method, tendered, text(b.reference, 'Reference number', 40, false), today(t), t, key],
        ...items.flatMap((i): Stmt[] => [
          ['INSERT INTO sale_items (sale_id, variant_id, label, qty, price, cost) VALUES (?, ?, ?, ?, ?, ?)', saleId, i.id, i.label, wanted.get(i.id)!, i.price, i.cost],
          ["INSERT INTO stock_moves (id, variant_id, user_id, kind, qty, created_at) VALUES (?, ?, ?, 'sale', ?, ?)", id(), i.id, userId, -wanted.get(i.id)!, t],
        ]),
      ]);
    } catch (e) {
      // Another cashier got there first, or this checkout was sent twice.
      const twin = await saleBy('checkout_key', key);
      if (twin) return c.json(twin);
      if (String(e).includes('enough_stock')) { refuseShort(await load()); throw new Problem(409, 'The stock just changed. Try again.'); }
      throw e;
    }
    return c.json(await saleBy('id', saleId));
  });
  app.get('/sales', async (c) => {
    const d = day(c.req.query('day') ?? today(now()), 'The day');
    return c.json(await withItems(await db.all<Omit<Sale, 'items'>>(`${SALE} WHERE s.day = ? ORDER BY s.number DESC`, d), 's.day = ?', d));
  });
  app.post('/sales/:id/void', owner, async (c) => {
    const saleId = c.req.param('id')!, t = now();
    if (!await db.first('SELECT id FROM sales WHERE id = ?', saleId)) throw new Problem(404, 'That sale was not found.');
    const open = 'EXISTS (SELECT 1 FROM sales WHERE id = ? AND voided_at IS NULL)';
    await db.batch([
      [`UPDATE variants SET stock = stock + (SELECT qty FROM sale_items WHERE sale_id = ? AND variant_id = variants.id) WHERE id IN (SELECT variant_id FROM sale_items WHERE sale_id = ?) AND ${open}`, saleId, saleId, saleId],
      [`INSERT INTO stock_moves (id, variant_id, user_id, kind, qty, created_at) SELECT 'void:' || sale_id || ':' || variant_id, variant_id, ?, 'void', qty, ? FROM sale_items WHERE sale_id = ? AND ${open}`, c.get('user').id, t, saleId, saleId],
      ['UPDATE sales SET voided_at = ?, voided_by = ? WHERE id = ? AND voided_at IS NULL', t, c.get('user').id, saleId],
    ]);
    return c.json(await saleBy('id', saleId));
  });

  /* Reports, staff and shop details */

  app.get('/reports', owner, async (c) => {
    const from = day(c.req.query('from'), 'The start date'), to = day(c.req.query('to'), 'The end date');
    const span = 's.day BETWEEN ? AND ? AND s.voided_at IS NULL';
    const [days, methods, top, stock] = await Promise.all([
      db.all<Report['days'][number]>(`SELECT s.day, COUNT(*) AS sales, SUM(s.total) AS total, SUM(s.total - (SELECT SUM(i.qty * i.cost) FROM sale_items i WHERE i.sale_id = s.id)) AS profit FROM sales s WHERE ${span} GROUP BY s.day ORDER BY s.day`, from, to),
      db.all<Report['methods'][number]>(`SELECT s.method, COUNT(*) AS sales, SUM(s.total) AS total FROM sales s WHERE ${span} GROUP BY s.method ORDER BY total DESC`, from, to),
      db.all<Report['top'][number]>(`SELECT i.variant_id AS variantId, MAX(i.label) AS label, SUM(i.qty) AS qty, SUM(i.qty * i.price) AS total FROM sale_items i JOIN sales s ON s.id = i.sale_id WHERE ${span} GROUP BY i.variant_id ORDER BY qty DESC, total DESC LIMIT 10`, from, to),
      db.first<{ value: number }>('SELECT COALESCE(SUM(v.stock * v.cost), 0) AS value FROM variants v JOIN products p ON p.id = v.product_id WHERE v.archived = 0 AND p.archived = 0'),
    ]);
    return c.json({ from, to, days, methods, top, stockValue: stock!.value } satisfies Report);
  });
  app.put('/shop', owner, async (c) => {
    const b = await read(c);
    await db.batch([['UPDATE shop SET name = ?, address = ? WHERE id = 1', text(b.name, 'Shop name', 60), text(b.address, 'Address', 120, false)]]);
    return c.json({ ok: true });
  });
  app.get('/users', owner, async (c) => c.json((await db.all<UserRow>(`SELECT ${USER} FROM users u ORDER BY u.role DESC, u.name COLLATE NOCASE`)).map(asUser)));
  app.post('/users', owner, async (c) => {
    const b = await read(c), name = username(b.username), [salt, hash] = await passColumns(proof(b.proof)), userId = id();
    if (await db.first('SELECT id FROM users WHERE username = ?', name)) throw new Problem(409, 'That username is taken.');
    await db.batch([['INSERT INTO users (id, name, username, role, salt, pass_hash) VALUES (?, ?, ?, ?, ?, ?)', userId, text(b.name, 'Name', 40), name, oneOf(b.role, ROLES, 'Role'), salt, hash]]);
    return c.json({ id: userId });
  });
  app.put('/users/:id', owner, async (c) => {
    const userId = c.req.param('id')!, b = await read(c), changes: Stmt[] = [];
    if (!await db.first('SELECT id FROM users WHERE id = ?', userId)) throw new Problem(404, 'That person was not found.');
    if (b.name !== undefined) changes.push(['UPDATE users SET name = ? WHERE id = ?', text(b.name, 'Name', 40), userId]);
    if (b.active !== undefined) {
      if (userId === c.get('user').id) throw new Problem(400, 'You cannot turn off your own login.');
      changes.push(['UPDATE users SET active = ? WHERE id = ?', b.active ? 1 : 0, userId]);
    }
    if (b.proof !== undefined) changes.push(['UPDATE users SET salt = ?, pass_hash = ? WHERE id = ?', ...await passColumns(proof(b.proof)), userId]);
    // A new password or a turned-off login signs that person out everywhere.
    if (b.proof !== undefined || b.active === false) changes.push(['DELETE FROM sessions WHERE user_id = ?', userId]);
    if (changes.length) await db.batch(changes);
    return c.json({ ok: true });
  });

  return app;
}
