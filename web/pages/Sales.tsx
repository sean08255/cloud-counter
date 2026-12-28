import { useCallback, useEffect, useState } from 'react';
import type { Sale } from '../../shared/types.ts';
import { api, message } from '../api.ts';
import { METHOD, dayName, money, time, today } from '../format.ts';
import { Dialog, Icon, Problem } from '../ui.tsx';

export function Sales({ owner, refresh }: { owner: boolean; refresh: () => Promise<void> }) {
  const [day, setDay] = useState(today()), [sales, setSales] = useState<Sale[] | null>(null), [error, setError] = useState('');
  const [voiding, setVoiding] = useState<Sale | null>(null), [busy, setBusy] = useState(false);
  const load = useCallback(() => api<Sale[]>('GET', `/sales?day=${day}`).then((s) => { setSales(s); setError(''); }, (e) => setError(message(e))), [day]);
  useEffect(() => { setSales(null); void load(); }, [load]);

  const move = (by: number) => setDay(new Date(Date.parse(`${day}T12:00:00Z`) + by * 86400_000).toISOString().slice(0, 10));
  const kept = (sales ?? []).filter((s) => !s.voidedAt);
  async function doVoid() {
    setBusy(true);
    try { await api('POST', `/sales/${voiding!.id}/void`); setVoiding(null); await Promise.all([load(), refresh()]); } catch (e) { setError(message(e)); setVoiding(null); }
    setBusy(false);
  }
  return (
    <div className="page">
      <header className="page-top">
        <h1>Sales</h1>
        <div className="days">
          <button type="button" className="round" onClick={() => move(-1)} aria-label="Day before"><Icon name="back" /></button>
          <input type="date" aria-label="Day" value={day} max={today()} onChange={(e) => e.target.value && setDay(e.target.value)} />
          <button type="button" className="round" disabled={day >= today()} onClick={() => move(1)} aria-label="Day after"><Icon name="next" /></button>
        </div>
      </header>
      <Problem>{error}</Problem>
      <p className="sum-line"><strong>{money(kept.reduce((n, s) => n + s.total, 0))}</strong> from {kept.length} {kept.length === 1 ? 'sale' : 'sales'} on {dayName(day)}</p>
      {sales && !sales.length && <p className="empty">No sales on this day.</p>}
      <ul className="rows">
        {sales?.map((s) => (
          <li key={s.id} className={s.voidedAt ? 'void' : ''}>
            <details>
              <summary>
                <span className="when"><b>#{s.number}</b><small>{time(s.createdAt)}</small></span>
                <span className="what">{s.items.map((i) => (i.qty > 1 ? `${i.qty} × ` : '') + i.label).join(' + ')}</span>
                <span className="how">{s.voidedAt ? 'Voided' : METHOD[s.method]}</span>
                <b className="sum">{money(s.total)}</b>
              </summary>
              <div className="more">
                <ul>{s.items.map((i) => <li key={i.variantId}><span>{i.qty} × {i.label}</span><span>{money(i.qty * i.price)}</span></li>)}{s.discount > 0 && <li><span>Discount</span><span>−{money(s.discount)}</span></li>}</ul>
                <p>Sold by {s.cashier}. {s.method === 'cash' ? `Cash received ${money(s.tendered)}, change ${money(s.tendered - s.total)}.` : s.reference && `Reference ${s.reference}.`}</p>
                {owner && !s.voidedAt && <button type="button" className="plain danger" onClick={() => setVoiding(s)}>Void this sale</button>}
              </div>
            </details>
          </li>
        ))}
      </ul>
      {voiding && (
        <Dialog title={`Void sale #${voiding.number}?`} onClose={() => !busy && setVoiding(null)}>
          <p>{money(voiding.total)} comes off your sales and the items go back into stock. The sale stays in the list, marked as voided. You can't undo this.</p>
          <div className="pair"><button type="button" className="plain" onClick={() => setVoiding(null)}>Keep the sale</button><button type="button" className="main bad" disabled={busy} onClick={() => void doVoid()}>Void sale</button></div>
        </Dialog>
      )}
    </div>
  );
}
