# AL QASR – Stationery Stock Updation System

Production-ready internal stock management and replenishment web application built with React, Vite, TypeScript, Tailwind CSS, Node.js, Express, and TiDB (MySQL-compatible serverless SQL).

## Features
- **Role-Based Access Control (`ADMIN` & `STAFF`)**: JWT authentication, bcrypt hashing, rate-limited login, backend route protection, and deactivated-account blocking.
- **Products Management**: Track product name, unit (`pcs`, `box`, `pack`, `dozen`, etc.), selling price (for stock valuation), current stock, minimum alert level, required target stock, and optional image upload. Deleting a product with movement history automatically deactivates it instead of erasing audit history.
- **Stock Updates (Single & Bulk)**: Transactional `STOCK IN`, `STOCK OUT`, and `ADJUST` (Damaged items, Missing items, Physical stock mismatch, Counting errors, Other) with row-level `SELECT ... FOR UPDATE` locks, negative-stock prevention, and all-or-nothing bulk mode.
- **Daily Physical Stock Count**: Server-assigned count date (1 per day), live short/extra difference calculation, Save Draft / Submit Final Count (auto-adjusts stock and writes `ADJUSTMENT` movements), Admin-only reopen, count history, and configurable evening reminder alerts (`DAILY_COUNT_REMINDER`).
- **Needed List**: Automatically lists every active product at or below minimum stock with `Quantity to Buy = Required Stock - Current Stock`, estimated cost, urgency sorting, print-friendly view, and PDF / Excel export for suppliers.
- **Stock Movements & Reports**: Complete movement ledger (`My Stock History` for Staff; full filterable ledger for Admin), Admin CSV / Excel / PDF reports (stock status & valuation, needed list, movements, damaged/missing items, daily count differences), notifications, immutable activity logs, settings, and full JSON database backup.

## Setup
1. Provision a TiDB Cloud cluster (or MySQL 8 database) and create `al_qasr` (and `al_qasr_test` for integration tests).
2. Copy `server/.env.example` to `server/.env` and configure:
   - `TIDB_HOST`, `TIDB_PORT`, `TIDB_USER`, `TIDB_PASSWORD`, `TIDB_DATABASE`, `TIDB_TEST_DATABASE`
   - `JWT_SECRET`, `CORS_ORIGIN`, `SEED_ADMIN_PASSWORD`, `SEED_STAFF_PASSWORD`
3. Install dependencies:
   ```bash
   npm install
   npm --prefix client install
   npm --prefix server install
   ```
4. Run TiDB schema migration and seed starter data:
   ```bash
   npm run db:seed
   ```
5. Start development servers:
   ```bash
   npm run dev
   ```
   - Frontend: http://localhost:5173
   - Backend API: http://localhost:5000

## Automated Tests & Build
```bash
npm run build
npm test
```

## Deployment
- **Frontend + Serverless API (Vercel)**: Root `vercel.json` builds `client/dist` and exposes `api/index.ts` for `/api/*`. Set `TIDB_*`, `JWT_SECRET`, and `NODE_ENV=production` in Vercel Environment Variables.
- **Separate Client / Server Hosting (Vercel + Render / Railway / Fly.io)**:
  - **Vercel (`client/`)**: Set Root Directory to `client`, `VITE_API_URL=https://<backend-host>/api`, `VITE_BACKEND_ORIGIN=https://<backend-host>`.
  - **Render / Railway / Fly.io (`server/`)**: Build with `npm install && npm run build`, start with `npm start`, run `npm run db:migrate`, and set `TIDB_*`, `JWT_SECRET`, and `CORS_ORIGIN`.
