import { useCallback, useEffect, useState } from 'react';
import { CATEGORIES, type Product, type Role, type Shop, type User } from '../shared/types.ts';
import { ApiError, DEMO, api, message } from './api.ts';
import { Login } from './pages/Login.tsx';
import { Reports } from './pages/Reports.tsx';
import { Sales } from './pages/Sales.tsx';
import { Sell, type Cart } from './pages/Sell.tsx';
import { Staff } from './pages/Staff.tsx';
import { Stock } from './pages/Stock.tsx';
import { Choices, Dialog, Icon, Problem } from './ui.tsx';

interface Me { shop: Shop | null; user: User | null }
const PAGES = [['sell', 'Sell'], ['sales', 'Sales'], ['stock', 'Stock'], ['reports', 'Reports'], ['settings', 'Shop']] as const;
type Page = (typeof PAGES)[number][0];

export function App() {
  const [me, setMe] = useState<Me | null>(null), [products, setProducts] = useState<Product[] | null>(null);
  const [page, setPage] = useState<Page>('sell'), [cart, setCart] = useState<Cart>({}), [error, setError] = useState(''), [about, setAbout] = useState(false);

  const loadMe = useCallback(() => api<Me>('GET', '/me').then(setMe, (e) => setError(message(e))), []);
  const refresh = useCallback(() => api<Product[]>('GET', '/products').then((p) => { setProducts(p.sort((a, b) => CATEGORIES.indexOf(a.category) - CATEGORIES.indexOf(b.category))); setError(''); }, (e) => {
    if (e instanceof ApiError && e.status === 401) setMe((m) => m && { ...m, user: null }); else setError(message(e));
  }), []);
  useEffect(() => { void loadMe(); }, [loadMe]);
  // Other devices sell from the same stock, so look for changes while the page is open.
  useEffect(() => {
    if (!me?.user) return;
    void refresh();
    const timer = setInterval(() => { if (!document.hidden) void refresh(); }, 20_000);
    return () => clearInterval(timer);
  }, [me?.user?.id, refresh]);

  if (me && !me.user) return <Login shop={me.shop} onDone={() => { setPage('sell'); setCart({}); setProducts(null); void loadMe(); }} />;
  if (!me?.user || !products) return <main className="wait">{error ? <Problem>{error}</Problem> : <p>Opening the shop…</p>}</main>;
  const actAs = async (role: Role) => { if (import.meta.env.MODE === 'demo') (await import('./demo.ts')).actAs(role); setPage('sell'); await loadMe(); };
  const owner = me.user.role === 'owner', pages = PAGES.filter(([id]) => owner || (id !== 'settings' && id !== 'reports'));
  const logOut = async () => { try { await api('POST', '/logout'); } catch (e) { return setError(message(e)); } setCart({}); setMe({ ...me, user: null }); };
  const low = products.flatMap((p) => p.variants).filter((v) => v.stock <= v.lowAt).length;
  return (
    <div className={`app${DEMO ? ' demo' : ''}`}>
      {DEMO && <p className="strip"><span>Demo with sample data. Try anything.</span><button type="button" onClick={() => setAbout(true)}>About</button></p>}
      <header className="top">
        <strong className="shop-name">{me.shop!.name}</strong>
        {DEMO && <Choices label="Try the demo as" value={me.user.role} onChange={(r) => void actAs(r)} options={[['owner', 'Owner'], ['cashier', 'Cashier']]} />}
        {!DEMO && <span className="who"><b>{me.user.name}</b><button type="button" className="link" onClick={() => void logOut()}>Log out</button></span>}
      </header>
      <nav aria-label="Main">{pages.map(([id, name]) => <button key={id} type="button" aria-current={page === id ? 'page' : undefined} onClick={() => setPage(id)}><Icon name={id} />{name}{id === 'stock' && low > 0 && <span className="low-count" title={`${low} low or sold out`}>{low}<span className="hidden"> low or sold out</span></span>}</button>)}</nav>
      <main key={page}><Problem>{error}</Problem>{page === 'sell' && <Sell products={products} cart={cart} setCart={setCart} refresh={refresh} />}
        {page === 'sales' && <Sales owner={owner} refresh={refresh} />}
        {page === 'stock' && <Stock products={products} owner={owner} refresh={refresh} />}
        {page === 'reports' && owner && <Reports />}
        {page === 'settings' && owner && <Staff shop={me.shop!} me={me.user} onChanged={loadMe} />}</main>
      {about && (
        <Dialog title="About this demo" onClose={() => setAbout(false)}>
          <div className="about">
            <p>Cloud Counter is a stock and sales system for a vape shop. Sell something, add a delivery, or void a sale, and the stock and reports follow.</p>
            <p>The shop, products and sales here are made up. Everything you do stays in this browser tab, and refreshing the page starts over.</p>
            <p>A real shop gets its own private copy with staff logins and stock shared between devices.</p>
            <p>Built with React, TypeScript, Hono and SQLite, with help from AI coding tools.</p>
          </div>
        </Dialog>
      )}
    </div>
  );
}
