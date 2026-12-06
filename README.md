# AL QASR – Stationery Shop Management System

Production-ready internal stationery shop management system built with React, Vite, TypeScript, Tailwind CSS, Node.js, Express, and TiDB (MySQL-compatible serverless SQL).

## Architecture
- `server/`: Express + TypeScript REST API, TiDB Cloud (`mysql2/promise` over TLS), JWT auth, Zod validation, FIFO inventory cost layers, PDF/Excel/CSV report exports, immutable audit logs.
- `client/`: React + Vite + TypeScript + Tailwind CSS responsive UI (320px mobile through 1920px+ desktop), Recharts analytics, POS billing with barcode scan support and printable receipts.

## Quick Setup
1. Provision a TiDB Cloud cluster (or MySQL 8 compatible database) and create `al_qasr` (and `al_qasr_test` if running tests).
2. Copy `server/.env.example` to `server/.env` and set `TIDB_HOST`, `TIDB_PORT`, `TIDB_USER`, `TIDB_PASSWORD`, `TIDB_DATABASE`, and `JWT_SECRET`.
3. Install dependencies:
   ```bash
   npm install
   npm --prefix server install
   npm --prefix client install
   ```
4. Run migrations and seed starter data:
   ```bash
   npm run db:seed
   ```
5. Start development servers:
   ```bash
   npm run dev
   ```
   - Frontend: http://localhost:5173
   - Backend API: http://localhost:5000

## Running Automated Integration Tests
```bash
npm test
```

## Deployment
- **Frontend (Vercel)**: Deploy `client/` with `vercel.json` SPA rewrites and set `VITE_API_URL` to your hosted Express API URL (plus `VITE_BACKEND_ORIGIN` for uploaded product images).
- **Backend (Render / Railway / Fly.io)**: Deploy `server/` with `npm run build && npm start` and run `npm run db:migrate` against your TiDB Cloud database.
