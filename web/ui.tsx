import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react';
import { flavorColour } from './format.ts';

const PATHS = {
  sell: 'M3 4h2l2 11h10l2-8H6M9 20h.01M16 20h.01', sales: 'M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6', stock: 'M4 8l8-4 8 4v8l-8 4-8-4zM4 8l8 4 8-4M12 12v8',
  reports: 'M4 20h16M7 16v-5M12 16V6M17 16v-8', settings: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 5v4M9 15v4', search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-4-4',
  close: 'M6 6l12 12M18 6L6 18', plus: 'M12 5v14M5 12h14', minus: 'M5 12h14', out: 'M10 4H5v16h5M14 8l4 4-4 4M18 12H9', back: 'M14 6l-6 6 6 6', next: 'M10 6l6 6-6 6', check: 'M5 12.5l4.5 4.5L19 7.5',
};
export const Icon = ({ name }: { name: keyof typeof PATHS }) => (
  <svg className="icon" viewBox="0 0 24 24" aria-hidden="true"><path d={PATHS[name]} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>
);

/** A little tank of the flavor's color. It empties as the stock runs down. */
export function Tank({ flavor, stock, lowAt }: { flavor: string; stock: number; lowAt: number }) {
  const full = stock <= 0 ? 0 : Math.max(.12, Math.min(1, stock / Math.max(lowAt * 4, 4)));
  return <span className="tank" style={{ '--c': flavorColour(flavor), '--full': full } as CSSProperties} aria-hidden="true"><i /></span>;
}

export function Dialog({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current!.showModal(); }, []);
  return (
    <dialog ref={ref} className={wide ? 'wide' : ''} aria-label={title} onCancel={(e) => { e.preventDefault(); onClose(); }}>
      <header><h2>{title}</h2><button type="button" className="round" onClick={onClose} aria-label="Close"><Icon name="close" /></button></header>
      {children}
    </dialog>
  );
}
export const Problem = ({ children }: { children: ReactNode }) => (children ? <p className="problem" role="alert">{children}</p> : null);

export function Choices<T extends string>({ label, options, value, onChange }: { label: string; options: readonly (readonly [T, string])[]; value: T; onChange: (v: T) => void }) {
  return (
    <div className="choices" role="group" aria-label={label}>
      {options.map(([v, name]) => <button key={v} type="button" aria-pressed={v === value} onClick={() => onChange(v)}>{name}</button>)}
    </div>
  );
}
