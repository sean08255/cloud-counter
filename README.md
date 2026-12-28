# Cloud Counter

**[Open the demo](https://sean08255.github.io/cloud-counter/)** (sample data, no sign-up)

A stock and sales system for a vape shop. Cashiers sell from any phone, tablet or computer, everyone shares the same stock, and the owner sees sales and profit.

- **Sell:** tap a flavor, take cash, GCash or Maya, get the change. A sale needs the 18+ check, and the last item can't be sold twice.
- **Sales:** each day's sales with details. Owners can void a sale, which puts the items back in stock.
- **Stock:** low and sold-out items, deliveries, shelf counts, damaged items, and a history of every change.
- **Reports:** sales, profit, best sellers and payment types for any dates, with an Excel download.
- **Shop:** shop details and staff logins. Cashiers don't see cost prices, profit or reports.

GCash and Maya are only recorded here. The app doesn't connect to them or move any money.

## Try the demo

```
npm install
npm run demo
```

The demo runs the same server code inside the browser with made-up data. Nothing is sent anywhere, and refreshing starts over. It builds into the `docs` folder, which GitHub Pages serves.

## Run it on one computer

```
npm run build
npm start
```

Open http://localhost:8787 and use the setup code printed in the terminal. Everything is saved in `shop.sqlite`, so back that file up. Other devices can't log in this way, because logins need HTTPS. Use Cloudflare for that.

## Put a real shop online (Cloudflare)

You need your own Cloudflare account. Each shop gets its own copy and database.

1. `npx wrangler login`
2. `npx wrangler d1 create cloud-counter`, then put the `database_id` it prints into `wrangler.jsonc`.
3. `npx wrangler d1 migrations apply cloud-counter --remote`
4. `npm run deploy`
5. `npx wrangler secret put SETUP_CODE` and type a long code only you know.
6. Open the address from step 4, enter that code, and create the owner login.

Back up now and then with `npx wrangler d1 export cloud-counter --remote --output backup.sql`.

There is no "forgot password" email. An owner can set a new password for anyone under Shop, so give a second trusted person an owner login.

## Not included yet

Barcode scanning, printed receipts, cash count per shift, and customer tabs (utang).

## Tests

`npm test` runs the stock, sales, login and report checks on both databases it supports (Node's SQLite and Cloudflare D1).

Built with React, TypeScript, Hono and SQLite, with help from AI coding tools.

The Red Hat Display and Red Hat Text fonts are used under the SIL Open Font License (see `web/public/red-hat-fonts.txt`).
