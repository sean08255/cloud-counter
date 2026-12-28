import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { passwordProof } from '../../shared/password.ts';
import type { Shop, User } from '../../shared/types.ts';
import { DEMO, api, message } from '../api.ts';
import { Dialog, Problem } from '../ui.tsx';

export function Staff({ shop, me, onChanged }: { shop: Shop; me: User; onChanged: () => Promise<void> }) {
  const [people, setPeople] = useState<User[]>([]), [error, setError] = useState(''), [saved, setSaved] = useState(false);
  const [adding, setAdding] = useState(false), [resetting, setResetting] = useState<User | null>(null);
  const load = useCallback(() => api<User[]>('GET', '/users').then(setPeople, (e) => setError(message(e))), []);
  useEffect(() => { void load(); }, [load]);
  const attempt = async (work: () => Promise<unknown>) => { setError(''); try { await work(); await load(); return true; } catch (e) { setError(message(e)); return false; } };
  const fields = (e: FormEvent<HTMLFormElement>) => { e.preventDefault(); return Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>; };
  return (
    <div className="page narrow">
      <header className="page-top"><h1>Shop and staff</h1></header>
      {!adding && !resetting && <Problem>{error}</Problem>}
      <form className="panel" onSubmit={async (e) => { const f = fields(e); if (await attempt(() => api('PUT', '/shop', f))) { setSaved(true); await onChanged(); } }} onChange={() => setSaved(false)}>
        <label className="field">Shop name<input name="name" defaultValue={shop.name} maxLength={60} required /></label>
        <label className="field">Address (optional)<input name="address" defaultValue={shop.address} maxLength={120} /></label>
        <button className="plain">{saved ? 'Saved' : 'Save shop details'}</button>
      </form>
      <section className="panel group">
        <header><h2>Staff</h2><button type="button" className="link" onClick={() => { setError(''); setAdding(true); }}>Add someone</button></header>
        <ul>{people.map((u) => (
          <li key={u.id} className={u.active ? '' : 'off'}>
            <span className="what"><b>{u.name}</b><small>{u.role === 'owner' ? 'Owner' : 'Cashier'} · {u.username}{!u.active && ' · login off'}</small></span>
            <button type="button" className="plain" onClick={() => { setError(''); setResetting(u); }}>New password</button>
            {u.id !== me.id && <button type="button" className="plain" onClick={() => void attempt(() => api('PUT', `/users/${u.id}`, { active: !u.active }))}>{u.active ? 'Turn off' : 'Turn on'}</button>}
          </li>
        ))}</ul>
      </section>
      <p><small>Cashiers can sell, see the day's sales and check stock. Only owners see cost prices, profit and this page, change stock, or void a sale.{DEMO && ' In this demo, use the switch at the top to see both.'}</small></p>
      {adding && <PasswordForm title="Add someone" action="Add to staff" error={error} onClose={() => setAdding(false)} extra={<>
        <label className="field">Name<input name="name" maxLength={40} required /></label>
        <label className="field">Can use the shop as<select name="role"><option value="cashier">Cashier</option><option value="owner">Owner</option></select></label>
        <label className="field">Username<input name="username" autoComplete="off" autoCapitalize="none" spellCheck={false} required /></label></>}
        onSubmit={async (f) => { if (await attempt(async () => api('POST', '/users', { name: f.name, role: f.role, username: f.username, proof: await passwordProof(f.username!, f.password!) }))) setAdding(false); }} />}
      {resetting && <PasswordForm title={`New password for ${resetting.name}`} action="Save password" error={error} onClose={() => setResetting(null)}
        onSubmit={async (f) => { if (await attempt(async () => api('PUT', `/users/${resetting.id}`, { proof: await passwordProof(resetting.username, f.password!) }))) { setResetting(null); if (resetting.id === me.id) await onChanged(); } }} />}
    </div>
  );
}

function PasswordForm({ title, action, error, extra, onClose, onSubmit }: { title: string; action: string; error: string; extra?: React.ReactNode; onClose: () => void; onSubmit: (f: Record<string, string>) => Promise<void> }) {
  const [busy, setBusy] = useState(false), [short, setShort] = useState(false);
  return (
    <Dialog title={title} onClose={onClose}>
      <form onSubmit={async (e) => { e.preventDefault(); const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>; setShort(f.password!.length < 8); if (f.password!.length < 8) return; setBusy(true); await onSubmit(f); setBusy(false); }}>
        {extra}
        <label className="field">Password (8 characters or more)<input name="password" type="password" minLength={8} autoComplete="new-password" required /></label>
        <Problem>{short ? 'Use a password with at least 8 characters.' : error}</Problem>
        <button className="main" disabled={busy}>{busy ? 'One moment…' : action}</button>
      </form>
    </Dialog>
  );
}
