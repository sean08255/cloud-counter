import { useEffect, useState, type KeyboardEvent } from 'react';
import type { Method, Report } from '../../shared/types.ts';
import { api, message } from '../api.ts';
import { METHOD, dayName, money, today } from '../format.ts';
import { Choices, Problem } from '../ui.tsx';

const RANGES = [['0', 'Today'], ['6', '7 days'], ['29', '30 days'], ['pick', 'Pick dates']] as const;
interface Bar { key: string; name: string; short: string; sales: number; total: number; profit: number }

/** One bar per day, or one per month when the range is long. Days without sales still get a slot. */
function toBars(r: Report): Bar[] {
  const found = new Map(r.days.map((d) => [d.day, d])), bars = new Map<string, Bar>();
  const start = Date.parse(`${r.from}T12:00:00Z`), count = Math.round((Date.parse(`${r.to}T12:00:00Z`) - start) / 86400_000) + 1, monthly = count > 62;
  for (let i = 0; i < count; i++) {
    const date = new Date(start + i * 86400_000), day = date.toISOString().slice(0, 10), key = monthly ? day.slice(0, 7) : day, d = found.get(day);
    const part = (o: Intl.DateTimeFormatOptions) => date.toLocaleDateString('en-PH', { ...o, timeZone: 'UTC' });
    const bar = bars.get(key) ?? { key, name: monthly ? part({ month: 'long', year: 'numeric' }) : dayName(day), short: monthly ? part({ month: 'short' }) : part({ month: 'short', day: 'numeric' }), sales: 0, total: 0, profit: 0 };
    bars.set(key, { ...bar, sales: bar.sales + (d?.sales ?? 0), total: bar.total + (d?.total ?? 0), profit: bar.profit + (d?.profit ?? 0) });
  }
  return [...bars.values()];
}
const clean = (max: number) => { const p = 10 ** Math.floor(Math.log10(Math.max(max, 1))); return [1, 2, 2.5, 5, 10].map((n) => n * p).find((n) => n * 2 >= max)!; };

export function Reports() {
  const [range, setRange] = useState<(typeof RANGES)[number][0]>('6'), [from, setFrom] = useState(today(6)), [to, setTo] = useState(today());
  const [report, setReport] = useState<Report | null>(null), [busy, setBusy] = useState(true), [error, setError] = useState(''), [table, setTable] = useState(false);
  const choose = (r: typeof range) => { setRange(r); if (r !== 'pick') { setFrom(today(Number(r))); setTo(today()); } };
  useEffect(() => {
    let old = false;
    if (from > to) { setError('The first date has to come before the last one.'); return; }
    setBusy(true);
    api<Report>('GET', `/reports?from=${from}&to=${to}`).then((r) => { if (!old) { setReport(r); setError(''); setBusy(false); } }, (e) => { if (!old) { setError(message(e)); setBusy(false); } });
    return () => { old = true; };
  }, [from, to]);

  const sum = (key: 'sales' | 'total' | 'profit') => report?.days.reduce((n, d) => n + d[key], 0) ?? 0;
  const bars = report ? toBars(report) : [], most = Math.max(1, ...(report?.top.map((t) => t.qty) ?? []));
  function download() {
    const lines = ['Date,Sales,Total,Profit', ...toBars({ ...report!, days: report!.days }).map((b) => [b.key, b.sales, (b.total / 100).toFixed(2), (b.profit / 100).toFixed(2)].join())];
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv' }));
    a.download = `sales-${report!.from}-to-${report!.to}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  return (
    <div className="page">
      <header className="page-top"><h1>Reports</h1><button type="button" className="plain" disabled={!sum('sales')} onClick={download}>Download for Excel</button></header>
      <div className="tools">
        <Choices label="Dates" value={range} onChange={choose} options={RANGES} />
        {range === 'pick' && <div className="days"><input type="date" aria-label="First day" value={from} max={to} onChange={(e) => e.target.value && setFrom(e.target.value)} /> to <input type="date" aria-label="Last day" value={to} min={from} max={today()} onChange={(e) => e.target.value && setTo(e.target.value)} /></div>}
      </div>
      <Problem>{error}</Problem>
      {report && (
        <div className={`report${busy ? ' busy' : ''}`}>
          <dl className="tiles">
            <div className="hero"><dt>Sales</dt><dd>{money(sum('total'))}</dd></div>
            <div><dt>Profit</dt><dd>{money(sum('profit'))}</dd></div>
            <div><dt>Number of sales</dt><dd>{sum('sales').toLocaleString('en-PH')}</dd></div>
            <div><dt>Stock on the shelf, at cost</dt><dd>{money(report.stockValue)}</dd></div>
          </dl>
          {!sum('sales') ? <p className="empty">No sales in these dates.</p> : <>
            {bars.length > 1 && (
              <section className="panel">
                <header className="panel-top"><h2>Sales per {bars[0]!.key.length === 7 ? 'month' : 'day'}</h2><button type="button" className="link" aria-pressed={table} onClick={() => setTable(!table)}>{table ? 'Show chart' : 'Show table'}</button></header>
                {table ? <Table bars={bars} /> : <Chart bars={bars} />}
              </section>
            )}
            <div className="halves">
              <section className="panel">
                <h2>Best sellers</h2>
                <ol className="best">{report.top.map((t) => <li key={t.variantId}><span>{t.label}</span><b>{t.qty}</b><i style={{ width: `${(t.qty / most) * 100}%` }} title={`${t.label}: ${t.qty} sold, ${money(t.total)}`} /></li>)}</ol>
              </section>
              <section className="panel"><h2>How people paid</h2><Payments methods={report.methods} total={sum('total')} /></section>
            </div>
          </>}
        </div>
      )}
    </div>
  );
}

function Chart({ bars }: { bars: Bar[] }) {
  const [on, setOn] = useState<number | null>(null);
  const step = clean(Math.max(...bars.map((b) => b.total)) / 100), top = step * 2 * 100, every = Math.ceil(bars.length / 7), b = on === null ? null : bars[on];
  const tick = (n: number) => (n && step * 2 >= 10_000 ? `₱${n / 1000}K` : `₱${n.toLocaleString('en-PH')}`);
  function keys(e: KeyboardEvent) {
    const next = { ArrowRight: Math.min(bars.length - 1, (on ?? -1) + 1), ArrowLeft: Math.max(0, (on ?? bars.length) - 1), Home: 0, End: bars.length - 1 }[e.key];
    if (next === undefined) return;
    e.preventDefault(); setOn(next);
  }
  return (
    <div className="chart" tabIndex={0} role="group" aria-label="Bar chart of sales. Use the left and right arrow keys to read each bar." onKeyDown={keys} onBlur={() => setOn(null)} onPointerLeave={(e) => { if (e.pointerType === 'mouse') setOn(null); }}>
      {[2, 1, 0].map((n) => <span key={n} className="grid" style={{ bottom: `${n * 50}%` }}><small>{tick(n * step)}</small></span>)}
      <div className="bars">{bars.map((x, i) => (
        <span key={x.key} className={i === on ? 'on' : ''} onPointerEnter={() => setOn(i)} onPointerDown={() => setOn(i)}>
          <i style={{ height: `${(x.total / top) * 100}%` }} />{(bars.length - 1 - i) % every === 0 && <small className={(bars.length - 1 - i) % (every * 2) ? 'extra' : ''}>{x.short}</small>}
        </span>
      ))}</div>
      <div className="tip" aria-live="polite" hidden={!b} style={{ left: `${(((on ?? 0) + .5) / bars.length) * 100}%`, transform: `translateX(-${(((on ?? 0) + .5) / bars.length) * 100}%)` }}>
        {b && <><b>{money(b.total)}</b><span>{b.name}</span><span>{b.sales} {b.sales === 1 ? 'sale' : 'sales'}, {money(b.profit)} profit</span></>}
      </div>
    </div>
  );
}
const Table = ({ bars }: { bars: Bar[] }) => (
  <div className="scroll"><table><thead><tr><th>Date</th><th>Sales</th><th>Total</th><th>Profit</th></tr></thead>
    <tbody>{[...bars].reverse().map((b) => <tr key={b.key}><td>{b.name}</td><td>{b.sales}</td><td>{money(b.total)}</td><td>{money(b.profit)}</td></tr>)}</tbody></table></div>
);
function Payments({ methods, total }: { methods: Report['methods']; total: number }) {
  const parts = (['cash', 'gcash', 'maya'] as Method[]).flatMap((m) => methods.filter((x) => x.method === m && x.total > 0)), share = (n: number) => `${Math.round((n / total) * 100)}%`;
  return (
    <>
      <div className="split" role="img" aria-label={parts.map((p) => `${METHOD[p.method]} ${share(p.total)}`).join(', ')}>{parts.map((p) => <i key={p.method} className={p.method} style={{ flexGrow: p.total }}>{p.total / total > .12 && share(p.total)}</i>)}</div>
      <ul className="paid">{parts.map((p) => <li key={p.method}><i className={p.method} /><span>{METHOD[p.method]}</span><small>{p.sales} {p.sales === 1 ? 'sale' : 'sales'}</small><b>{money(p.total)}</b></li>)}</ul>
    </>
  );
}
