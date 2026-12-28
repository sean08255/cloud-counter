import { useEffect, useMemo, useState } from 'react';
import { CATEGORIES, type Category, type Method, type Product, type Sale, type Variant } from '../../shared/types.ts';
import { ApiError, api, message } from '../api.ts';
import { CATEGORY, METHOD, centavos, flavorColour, money, variantName } from '../format.ts';
import { Choices, Dialog, Icon, Problem, Tank } from '../ui.tsx';

export type Cart = Record<string, number>;
interface Props { products: Product[]; cart: Cart; setCart: (c: Cart) => void; refresh: () => Promise<void> }

export function Sell({ products, cart, setCart, refresh }: Props) {
  const [query, setQuery] = useState(''), [category, setCategory] = useState<Category | 'all'>('all');
  const [open, setOpen] = useState(false), [paying, setPaying] = useState(false), [done, setDone] = useState<Sale | null>(null), [notice, setNotice] = useState('');

  const all = useMemo(() => new Map(products.flatMap((p) => p.variants.map((v) => [v.id, { ...v, product: p }] as const))), [products]);
  const lines = Object.entries(cart).flatMap(([id, qty]) => { const v = all.get(id); return v ? [{ v, qty }] : []; });
  const count = lines.reduce((n, l) => n + l.qty, 0), subtotal = lines.reduce((n, l) => n + l.qty * l.v.price, 0);
  const change = (v: Variant, by: number) => {
    const qty = Math.min(v.stock, (cart[v.id] ?? 0) + by), { [v.id]: _, ...rest } = cart;
    setCart(qty > 0 ? { ...cart, [v.id]: qty } : rest);
    setNotice('');
  };
  // Another cashier may sell something that is waiting in this cart. Never change the cart while a customer is paying.
  useEffect(() => {
    if (paying) return;
    const next: Cart = {}, news: string[] = [];
    for (const [id, qty] of Object.entries(cart)) {
      const v = all.get(id), stock = v?.stock ?? 0;
      if (stock) next[id] = Math.min(qty, stock);
      if (stock < qty) news.push(!v ? 'An item is no longer sold, so it left the cart.' : `${v.flavor ? `${v.product.name} ${variantName(v)}` : v.product.name}: ${stock ? `only ${stock} left, so the cart now has ${stock}` : 'sold out, so it left the cart'}.`);
    }
    if (news.length) { setCart(next); setNotice(news.join(' ')); }
  }, [all, cart, paying]);

  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = products.filter((p) => category === 'all' || p.category === category).map((p) => ({
    ...p, variants: p.variants.filter((v) => { const s = `${p.name} ${p.brand} ${variantName(v)}`.toLowerCase(); return words.every((w) => s.includes(w)); }),
  })).filter((p) => p.variants.length);
  // Products without flavors share one group per category, so each takes a single button.
  const plain = (p: Product) => p.variants.length === 1 && !p.variants[0]!.flavor;
  const groups = shown.filter((p) => !plain(p)).map((p) => ({ title: p.name, rank: CATEGORIES.indexOf(p.category), products: [p] }));
  for (const c of CATEGORIES) { const some = shown.filter((p) => plain(p) && p.category === c); if (some.length) groups.push({ title: CATEGORY[c], rank: CATEGORIES.indexOf(c) + .5, products: some }); }
  groups.sort((a, b) => a.rank - b.rank);
  const used = CATEGORIES.filter((c) => products.some((p) => p.category === c));

  return (
    <div className="sell">
      <section className="shelf" aria-label="Products">
        <div className="tools">
          <label className="search"><Icon name="search" /><input type="search" placeholder="Search product or flavor" aria-label="Search product or flavor" value={query} onChange={(e) => setQuery(e.target.value)} /></label>
          <Choices label="Category" value={category} onChange={setCategory} options={[['all', 'All'], ...used.map((c) => [c, CATEGORY[c]] as const)]} />
        </div>
        {groups.map((g) => (
          <section key={g.products[0]!.id} className="product">
            <h2>{g.title}</h2>
            <div className="flavors">
              {g.products.flatMap((p) => p.variants.map((v) => {
                const inCart = cart[v.id] ?? 0, left = v.stock - inCart;
                return (
                  <button key={v.id} type="button" className="flavor" disabled={left <= 0} onClick={() => change(v, 1)} aria-label={`Add ${p.name} ${variantName(v)}, ${money(v.price)}, ${left} left`}>
                    <Tank flavor={v.flavor} stock={left} lowAt={v.lowAt} />
                    <span className="what"><b>{v.flavor || p.name}</b>{v.nicotine !== null && <small>{v.nicotine}mg</small>}</span>
                    <span className="price">{money(v.price)}</span>
                    <span className={`left${left <= v.lowAt ? ' low' : ''}`}>{v.stock <= 0 ? 'Sold out' : `${left} left`}</span>
                    {inCart > 0 && <span className="badge" key={inCart}>{inCart}</span>}
                  </button>
                );
              }))}
            </div>
          </section>
        ))}
        {!shown.length && <p className="empty">{products.length ? 'Nothing matches that search.' : 'No products yet. The owner can add them under Stock.'}</p>}
      </section>

      <aside className={`cart${open ? ' open' : ''}`} aria-label="Current sale">
        <header><h2>Current sale</h2>{count > 0 && <button type="button" className="link" onClick={() => { setCart({}); setNotice(''); setOpen(false); }}>Clear</button>}<button type="button" className="round only-phone" onClick={() => setOpen(false)} aria-label="Back to products"><Icon name="close" /></button></header>
        {notice && <p className="notice" role="alert">{notice}</p>}
        {lines.length ? (
          <ul>
            {lines.map(({ v, qty }) => (
              <li key={v.id}>
                <i className="dot" style={{ background: flavorColour(v.flavor) }} />
                <span className="what"><b>{v.product.name}</b>{(v.flavor || v.nicotine !== null) && <small>{variantName(v)}</small>}</span>
                <span className="sum">{money(v.price * qty)}</span>
                <span className="step">
                  <button type="button" onClick={() => change(v, -1)} aria-label={`One less ${v.product.name} ${variantName(v)}`}><Icon name="minus" /></button>
                  <output>{qty}</output>
                  <button type="button" onClick={() => change(v, 1)} disabled={qty >= v.stock} aria-label={`One more ${v.product.name} ${variantName(v)}`}><Icon name="plus" /></button>
                </span>
              </li>
            ))}
          </ul>
        ) : <p className="empty">Tap a flavor to add it here.</p>}
        <footer><p><span>Total</span><strong>{money(subtotal)}</strong></p><button type="button" className="main" disabled={!count} onClick={() => setPaying(true)}>Take payment</button></footer>
      </aside>
      {count > 0 && !open && <button type="button" className="main cart-bar only-phone" onClick={() => setOpen(true)}><span>{count} {count === 1 ? 'item' : 'items'}</span><b>{money(subtotal)}</b><span>View sale</span></button>}

      {paying && <Payment subtotal={subtotal} items={lines.map((l) => ({ variantId: l.v.id, qty: l.qty }))} refresh={refresh} onClose={(unsure) => { setPaying(false); if (unsure) { setNotice('The connection dropped during payment, so that sale may already be saved. Check Sales before you charge again.'); void refresh(); } }} onRefused={(why) => { setPaying(false); setNotice(why); }}
        onDone={(sale) => { setPaying(false); setOpen(false); setCart({}); setDone(sale); void refresh(); }} />}
      {done && (
        <Dialog title={`Sale #${done.number} saved`} onClose={() => setDone(null)}>
          <div className="done">
            <span className="tick"><Icon name="check" /></span>
            {done.method === 'cash' ? <p>Change<strong>{money(done.tendered - done.total)}</strong></p> : <p>Paid by {METHOD[done.method]}<strong>{money(done.total)}</strong></p>}
          </div>
          <button type="button" className="main" autoFocus onClick={() => setDone(null)}>Next customer</button>
        </Dialog>
      )}
    </div>
  );
}

function Payment({ subtotal, items, refresh, onClose, onRefused, onDone }: { subtotal: number; items: { variantId: string; qty: number }[]; refresh: () => Promise<void>; onClose: (unsure: boolean) => void; onRefused: (why: string) => void; onDone: (s: Sale) => void }) {
  // The key stays the same while this window is open, so pressing the button again after a bad connection never sells twice.
  const [key] = useState(() => crypto.randomUUID());
  const [method, setMethod] = useState<Method>('cash'), [cash, setCash] = useState(''), [off, setOff] = useState(''), [reference, setReference] = useState('');
  const [adult, setAdult] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState(''), [unsure, setUnsure] = useState(false);

  const discount = off.trim() ? centavos(off) : 0, okDiscount = discount !== null && discount <= subtotal;
  const total = subtotal - (okDiscount ? discount : 0), received = centavos(cash);
  const quick = [...new Set([total, ...[10000, 50000, 100000].map((n) => Math.ceil(total / n) * n)])].slice(0, 4);
  const ready = okDiscount && adult && (method !== 'cash' || (received !== null && received >= total));

  async function pay() {
    setBusy(true); setError('');
    try {
      onDone(await api<Sale>('POST', '/sales', { key, items, discount, total, method, tendered: received ?? 0, reference, ageChecked: adult }));
    } catch (e) {
      // The stock or a price changed, so go back to the cart and show it fresh.
      if (e instanceof ApiError && e.status === 409) { await refresh(); onRefused(message(e)); return; }
      const lost = !(e instanceof ApiError) || e.status === 0 || e.status >= 500;
      if (lost) setUnsure(true);
      setError(lost ? 'No answer from the shop. Check the internet, then press Finish sale again. It will only be counted once.' : message(e)); setBusy(false);
    }
  }
  return (
    <Dialog title="Take payment" onClose={() => !busy && onClose(unsure)}>
      <form onSubmit={(e) => { e.preventDefault(); if (ready && !busy) void pay(); }}>
        <p className="due"><span>To pay</span><strong>{money(total)}</strong></p>
        <Choices label="Payment" value={method} onChange={setMethod} options={(['cash', 'gcash', 'maya'] as const).map((m) => [m, METHOD[m]] as const)} />
        {method === 'cash' ? (
          <>
            <label className="field">Cash received<input inputMode="decimal" autoComplete="off" autoFocus value={cash} onChange={(e) => setCash(e.target.value)} /></label>
            <div className="quick">{quick.map((n, i) => <button key={n} type="button" onClick={() => setCash(String(n / 100))}>{i ? money(n) : 'Exact'}</button>)}</div>
            <p className="change" aria-live="polite"><span>{received !== null && received < total ? 'Still short' : 'Change'}</span><b>{received === null ? '–' : money(Math.abs(received - total))}</b></p>
          </>
        ) : <label className="field">Reference number (optional)<input inputMode="numeric" autoComplete="off" maxLength={40} value={reference} onChange={(e) => setReference(e.target.value)} /></label>}
        <label className="field">Discount in pesos (optional)<input inputMode="decimal" autoComplete="off" value={off} onChange={(e) => setOff(e.target.value)} aria-invalid={!okDiscount} /></label>
        <label className="adult"><input type="checkbox" checked={adult} onChange={(e) => setAdult(e.target.checked)} /><span><b>Customer is 18 or older</b><small>I checked a valid ID.</small></span></label>
        <Problem>{error || (!okDiscount && 'The discount has to be an amount up to the total.')}</Problem>
        <button className="main" disabled={!ready || busy}>{busy ? 'Saving…' : `Finish sale, ${money(total)}`}</button>
      </form>
    </Dialog>
  );
}
