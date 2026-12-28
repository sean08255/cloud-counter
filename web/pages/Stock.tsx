import { useEffect, useState } from 'react';
import { CATEGORIES, type Adjustment, type Category, type Move, type Product, type Variant } from '../../shared/types.ts';
import { api, message } from '../api.ts';
import { CATEGORY, centavos, money, time, today, variantName } from '../format.ts';
import { Choices, Dialog, Icon, Problem, Tank } from '../ui.tsx';

interface Props { products: Product[]; owner: boolean; refresh: () => Promise<void> }
const isLow = (v: Variant) => v.stock <= v.lowAt;

export function Stock({ products, owner, refresh }: Props) {
  const [show, setShow] = useState<'all' | 'low'>('all'), [query, setQuery] = useState('');
  const [changing, setChanging] = useState<{ p: Product; v: Variant } | null>(null), [editing, setEditing] = useState<Product | 'new' | null>(null), [history, setHistory] = useState(false);
  const low = products.flatMap((p) => p.variants).filter(isLow).length, words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const list = products.map((p) => ({ p, variants: p.variants.filter((v) => (show === 'all' || isLow(v)) && words.every((w) => `${p.name} ${p.brand} ${variantName(v)}`.toLowerCase().includes(w))) })).filter((x) => x.variants.length);
  const saved = async () => { setChanging(null); setEditing(null); await refresh(); };
  return (
    <div className="page">
      <header className="page-top"><h1>Stock</h1>{owner && <div className="pair"><button type="button" className="plain" onClick={() => setHistory(true)}>History</button><button type="button" className="main small" onClick={() => setEditing('new')}>Add product</button></div>}</header>
      <div className="tools">
        <label className="search"><Icon name="search" /><input type="search" placeholder="Search product or flavor" aria-label="Search product or flavor" value={query} onChange={(e) => setQuery(e.target.value)} /></label>
        <Choices label="Show" value={show} onChange={setShow} options={[['all', 'Everything'], ['low', `Low or sold out (${low})`]]} />
      </div>
      {!list.length && <p className="empty">{!products.length ? 'No products yet.' : show === 'low' && !query ? 'Nothing is running low.' : 'Nothing matches that search.'}</p>}
      {list.map(({ p, variants }) => (
        <section key={p.id} className="panel group">
          <header><h2>{p.name}</h2><small>{CATEGORY[p.category]}</small>{owner && <button type="button" className="link" onClick={() => setEditing(p)} aria-label={`Edit ${p.name}`}>Edit</button>}</header>
          <ul>{variants.map((v) => (
            <li key={v.id}>
              <Tank flavor={v.flavor} stock={v.stock} lowAt={v.lowAt} />
              <span className="what"><b>{v.flavor || p.name}</b><small>{[v.nicotine === null ? '' : `${v.nicotine}mg`, money(v.price), owner ? `cost\u00a0${money(v.cost!)}` : ''].filter(Boolean).join(' · ')}</small></span>
              <span className={`left${isLow(v) ? ' low' : ''}`}>{v.stock ? `${v.stock} left` : 'Sold out'}</span>
              {owner && <button type="button" className="plain" onClick={() => setChanging({ p, v })} aria-label={`Change stock of ${p.name} ${variantName(v)}`}>Change</button>}
            </li>
          ))}</ul>
        </section>
      ))}
      {changing && <StockChange {...changing} onClose={() => setChanging(null)} onSaved={saved} />}
      {editing && <ProductForm product={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onSaved={saved} />}
      {history && <History onClose={() => setHistory(false)} />}
    </div>
  );
}

const REASONS = [['delivery', 'Delivery'], ['count', 'Shelf count'], ['damaged', 'Damaged']] as const;
function StockChange({ p, v, onClose, onSaved }: { p: Product; v: Variant; onClose: () => void; onSaved: () => Promise<void> }) {
  const [kind, setKind] = useState<Adjustment>('delivery'), [typed, setTyped] = useState(''), [note, setNote] = useState(''), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const qty = /^\d{1,6}$/.test(typed) ? Number(typed) : null, after = qty === null ? null : kind === 'count' ? qty : kind === 'delivery' ? v.stock + qty : v.stock - qty;
  const ready = qty !== null && after! >= 0 && (kind === 'count' || qty > 0);
  async function save() { setBusy(true); try { await api('POST', '/stock', { variantId: v.id, kind, qty, note }); await onSaved(); } catch (e) { setError(message(e)); setBusy(false); } }
  return (
    <Dialog title={`${p.name}${v.flavor ? `, ${variantName(v)}` : ''}`} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); if (ready && !busy) void save(); }}>
        <Choices label="Reason" value={kind} onChange={setKind} options={REASONS} />
        <label className="field">{{ delivery: 'How many arrived?', count: 'How many are on the shelf?', damaged: 'How many are damaged or lost?' }[kind]}<input inputMode="numeric" autoComplete="off" autoFocus value={typed} onChange={(e) => setTyped(e.target.value)} /></label>
        <label className="field">Note (optional)<input maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} /></label>
        <p className="change"><span>Stock now {v.stock}</span><b>{after === null ? '–' : after < 0 ? 'Not enough' : `${after} after this`}</b></p>
        <Problem>{error}</Problem>
        <button className="main" disabled={!ready || busy}>Save</button>
      </form>
    </Dialog>
  );
}

interface Row { key: string; id?: string; flavor: string; nicotine: string; price: string; cost: string; stock: string; lowAt: string }
const pesos = (n: number) => String(n / 100);
function ProductForm({ product, onClose, onSaved }: { product: Product | null; onClose: () => void; onSaved: () => Promise<void> }) {
  const [name, setName] = useState(product?.name ?? ''), [brand, setBrand] = useState(product?.brand ?? ''), [category, setCategory] = useState<Category>(product?.category ?? 'disposable');
  const [rows, setRows] = useState<Row[]>(() => product?.variants.map((v) => ({ key: v.id, id: v.id, flavor: v.flavor, nicotine: v.nicotine === null ? '' : String(v.nicotine), price: pesos(v.price), cost: pesos(v.cost!), stock: '', lowAt: String(v.lowAt) }))
    ?? [{ key: 'first', flavor: '', nicotine: '', price: '', cost: '', stock: '', lowAt: '5' }]);
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [removing, setRemoving] = useState(false);
  const set = (key: string, change: Partial<Row>) => setRows(rows.map((r) => (r.key === key ? { ...r, ...change } : r)));
  // A new flavor usually costs the same as the last one, so start from its numbers.
  const add = () => setRows([...rows, { ...rows.at(-1)!, key: crypto.randomUUID(), id: undefined, flavor: '', stock: '' }]);

  async function save() {
    const variants = [];
    for (const r of rows) {
      const price = centavos(r.price), cost = centavos(r.cost || '0'), nicotine = r.nicotine.trim() ? Number(r.nicotine) : null, title = r.flavor.trim() || 'the first line';
      if (!price) return setError(`Add a selling price for ${title}.`);
      if (cost === null) return setError(`Check the cost for ${title}.`);
      if (nicotine !== null && !(nicotine >= 0 && nicotine <= 100)) return setError(`Check the nicotine strength for ${title}.`);
      if (![r.stock || '0', r.lowAt || '0'].every((n) => /^\d{1,6}$/.test(n))) return setError(`Use whole numbers for the stock of ${title}.`);
      variants.push({ id: r.id, flavor: r.flavor, nicotine, price, cost, lowAt: Number(r.lowAt || 0), stock: Number(r.stock || 0) });
    }
    if (new Set(variants.map((v) => variantName({ ...v, flavor: v.flavor.trim().toLowerCase() }))).size < variants.length) return setError('Two lines have the same flavor and strength.');
    setBusy(true); setError('');
    try { await api(product ? 'PUT' : 'POST', product ? `/products/${product.id}` : '/products', { name, brand, category, variants }); await onSaved(); } catch (e) { setError(message(e)); setBusy(false); }
  }
  async function remove() { setBusy(true); try { await api('DELETE', `/products/${product!.id}`); await onSaved(); } catch (e) { setError(message(e)); setBusy(false); } }
  const cell = (r: Row, field: keyof Omit<Row, 'key' | 'id'>, label: string, mode: 'text' | 'decimal' | 'numeric') => (
    <label className="field">{label}<input inputMode={mode} autoComplete="off" value={r[field] ?? ''} onChange={(e) => set(r.key, { [field]: e.target.value })} /></label>
  );
  return (
    <Dialog wide title={product ? `Edit ${product.name}` : 'Add product'} onClose={() => !busy && onClose()}>
      <form onSubmit={(e) => { e.preventDefault(); if (!busy) void save(); }}>
        <div className="thirds">
          <label className="field">Product name<input required maxLength={80} value={name} onChange={(e) => setName(e.target.value)} /></label>
          <label className="field">Brand (optional)<input maxLength={60} value={brand} onChange={(e) => setBrand(e.target.value)} /></label>
          <label className="field">Category<select value={category} onChange={(e) => setCategory(e.target.value as Category)}>{CATEGORIES.map((c) => <option key={c} value={c}>{CATEGORY[c]}</option>)}</select></label>
        </div>
        {rows.map((r) => (
          <fieldset key={r.key}>
            <legend className="hidden">{r.flavor || 'New flavor'}</legend>
            {cell(r, 'flavor', 'Flavor or color', 'text')}{cell(r, 'nicotine', 'Nicotine mg', 'decimal')}{cell(r, 'price', 'Price ₱', 'decimal')}{cell(r, 'cost', 'Cost ₱', 'decimal')}
            {r.id ? <p className="field">In stock<output>{product!.variants.find((v) => v.id === r.id)?.stock}</output></p> : cell(r, 'stock', 'In stock', 'numeric')}
            {cell(r, 'lowAt', 'Warn at', 'numeric')}
            <button type="button" className="round" disabled={rows.length === 1} onClick={() => setRows(rows.filter((x) => x.key !== r.key))} aria-label={`Remove ${r.flavor || 'this line'}`}><Icon name="close" /></button>
          </fieldset>
        ))}
        <button type="button" className="plain" onClick={add} disabled={rows.length >= 40}>Add another flavor or color</button>
        <Problem>{error}</Problem>
        <button className="main" disabled={busy}>Save product</button>
        {product && (removing
          ? <p className="sure">Remove {product.name} from the shop? Old sales keep it. <button type="button" className="plain danger" disabled={busy} onClick={() => void remove()}>Yes, remove it</button></p>
          : <button type="button" className="link danger" onClick={() => setRemoving(true)}>Remove this product</button>)}
      </form>
    </Dialog>
  );
}

const KIND: Record<string, string> = { opening: 'Starting stock', delivery: 'Delivery', sale: 'Sold', void: 'Voided sale', count: 'Shelf count', damaged: 'Damaged' };
function History({ onClose }: { onClose: () => void }) {
  const [moves, setMoves] = useState<Move[] | null>(null), [error, setError] = useState('');
  useEffect(() => { api<Move[]>('GET', '/stock/moves').then(setMoves, (e) => setError(message(e))); }, []);
  const day = (t: number) => { const d = new Date(t + 8 * 3600_000).toISOString().slice(0, 10); return d === today() ? 'Today' : new Date(t).toLocaleDateString('en-PH', { month: 'short', day: 'numeric', timeZone: 'Asia/Manila' }); };
  return (
    <Dialog wide title="Stock history" onClose={onClose}>
      <Problem>{error}</Problem>
      <ul className="history">{moves?.map((m) => <li key={m.id}><b className={m.qty < 0 ? '' : 'up'}>{m.qty > 0 ? `+${m.qty}` : m.qty}</b><span className="what"><b>{m.label}</b><small>{KIND[m.kind]}{m.note && `: ${m.note}`}</small></span><small>{day(m.createdAt)}, {time(m.createdAt)}<br />{m.by}</small></li>)}</ul>
    </Dialog>
  );
}
