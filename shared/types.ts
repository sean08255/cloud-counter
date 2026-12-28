export const CATEGORIES = ['disposable', 'pod', 'juice', 'device', 'parts', 'other'] as const;
export const METHODS = ['cash', 'gcash', 'maya'] as const;
export const ROLES = ['owner', 'cashier'] as const;
export const ADJUSTMENTS = ['delivery', 'count', 'damaged'] as const;
export type Category = (typeof CATEGORIES)[number];
export type Method = (typeof METHODS)[number];
export type Role = (typeof ROLES)[number];
export type Adjustment = (typeof ADJUSTMENTS)[number];

export interface User { id: string; name: string; username: string; role: Role; active: boolean }
export interface Shop { name: string; address: string }
/** Cost is only sent to the owner. */
export interface Variant { id: string; flavor: string; nicotine: number | null; price: number; cost?: number; stock: number; lowAt: number }
export interface Product { id: string; name: string; brand: string; category: Category; variants: Variant[] }
export interface SaleItem { variantId: string; label: string; qty: number; price: number }
export interface Sale {
  id: string; number: number; cashier: string; subtotal: number; discount: number; total: number;
  method: Method; tendered: number; reference: string; day: string; createdAt: number; voidedAt: number | null; items: SaleItem[];
}
export interface Move { id: string; label: string; kind: string; qty: number; note: string; by: string; createdAt: number }
export interface Report {
  from: string; to: string;
  days: { day: string; sales: number; total: number; profit: number }[];
  methods: { method: Method; sales: number; total: number }[];
  top: { variantId: string; label: string; qty: number; total: number }[];
  stockValue: number;
}
