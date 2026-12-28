import type { Category, Method } from '../shared/types.ts';

const peso = new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP' });
/** Centavos to "₱350" or "₱350.50". */
export const money = (centavos: number) => peso.format(centavos / 100).replace(/\.00$/, '');
/** What someone typed, in centavos. Null when it is not an amount. */
export const centavos = (typed: string) => {
  const s = typed.replace(/[₱,\s]/g, '');
  return /^\d+(\.\d{0,2})?$/.test(s) ? Math.round(Number(s) * 100) : null;
};
export const time = (t: number) => new Date(t).toLocaleTimeString('en-PH', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Manila' });
export const dayName = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString('en-PH', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
export const today = (daysAgo = 0) => new Date(Date.now() + 8 * 3600_000 - daysAgo * 86400_000).toISOString().slice(0, 10);

export const CATEGORY: Record<Category, string> = { disposable: 'Disposables', pod: 'Pods', juice: 'Juice', device: 'Devices', parts: 'Parts', other: 'Other' };
export const METHOD: Record<Method, string> = { cash: 'Cash', gcash: 'GCash', maya: 'Maya' };

const COLOURS: [RegExp, string][] = [
  [/menthol|mint|arctic|ice|cool|frost/i, '#22B8CF'], [/tobacco|coffee|cola|brown|bronze/i, '#A0693A'], [/mango|orange|peach|sunset|amber/i, '#FF922B'],
  [/grape|violet|taro|purple|plum/i, '#845EF7'], [/lychee|pink|guava|rose/i, '#F06595'], [/berry|cherry|ember|red|watermelon/i, '#F03E3E'],
  [/apple|melon|kiwi|meadow|green|lime|matcha/i, '#51CF66'], [/lemon|banana|pineapple|yellow|gold|honey/i, '#FAB005'], [/blue|tide|navy|sky/i, '#339AF0'],
  [/black|night|carbon/i, '#343A40'], [/silver|grey|gray|steel|white|cotton/i, '#ADB5BD'],
];
/** Every flavor keeps the same color everywhere in the app. */
export function flavorColour(flavor: string) {
  const known = COLOURS.find(([words]) => words.test(flavor));
  if (known) return known[1];
  if (!flavor) return '#6C8EAD';
  let n = 0;
  for (const c of flavor) n = (n * 31 + c.charCodeAt(0)) % 360;
  return `hsl(${n} 65% 55%)`;
}
export const variantName = (v: { flavor: string; nicotine: number | null }) => [v.flavor, v.nicotine === null ? '' : `${v.nicotine}mg`].filter(Boolean).join(' ') || 'Standard';
