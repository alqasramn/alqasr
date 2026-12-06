import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { execute, pool, queryOne } from '../db/pool.js';
import { seedDatabase } from '../db/seed.js';

const app = createApp();

let adminToken = '';
let salesmanToken = '';
let salesman2Token = '';
let categoryId = 0;
let createdProductId = 0;
let createdSaleId = 0;
let createdSaleItemId = 0;

beforeAll(async () => {
  process.env.SEED_SAMPLE_DATA = 'true';
  await execute('SET FOREIGN_KEY_CHECKS = 0');
  const tables = [
    'notification_reads',
    'notifications',
    'activity_logs',
    'expenses',
    'return_items',
    'returns',
    'sale_items',
    'sales',
    'stock_movements',
    'inventory_cost_layers',
    'purchase_items',
    'purchases',
    'customers',
    'suppliers',
    'products',
    'categories',
    'shop_settings',
    'users',
    'roles',
    'schema_migrations',
  ];
  for (const t of tables) {
    await execute(`DROP TABLE IF EXISTS ${t}`);
  }
  await execute('SET FOREIGN_KEY_CHECKS = 1');

  await seedDatabase();
});

afterAll(async () => {
  await pool.end();
});

describe('AL QASR TiDB Complete System Integration Tests', () => {
  it('1. Authenticates Admin and rejects invalid credentials', async () => {
    const badRes = await request(app)
      .post('/api/auth/login')
      .send({ username: 'admin', password: 'WrongPassword123' });
    expect(badRes.status).toBe(401);

    const okRes = await request(app)
      .post('/api/auth/login')
      .send({ username: 'admin', password: process.env.SEED_ADMIN_PASSWORD || 'AlQasrAdmin@2026' });
    expect(okRes.status).toBe(200);
    expect(okRes.body.user.role).toBe('ADMIN');
    expect(okRes.body.token).toBeTruthy();
    adminToken = okRes.body.token;
  });

  it('2. Authenticates Salesman and enforces RBAC across Admin endpoints', async () => {
    const loginRes = await request(app)
      .post('/api/auth/login')
      .send({ username: 'salesman1', password: process.env.SEED_SALESMAN_PASSWORD || 'Salesman@2026' });
    expect(loginRes.status).toBe(200);
    expect(loginRes.body.user.role).toBe('SALESMAN');
    salesmanToken = loginRes.body.token;

    const checks = await Promise.all([
      request(app).get('/api/dashboard/admin').set('Authorization', `Bearer ${salesmanToken}`),
      request(app).get('/api/reports/financial').set('Authorization', `Bearer ${salesmanToken}`),
      request(app).get('/api/settings').set('Authorization', `Bearer ${salesmanToken}`),
      request(app).get('/api/users/salesmen').set('Authorization', `Bearer ${salesmanToken}`),
      request(app)
        .post('/api/products')
        .set('Authorization', `Bearer ${salesmanToken}`)
        .send({
          name: 'Unauthorized Pen',
          categoryId: 1,
          purchasePrice: 5,
          sellingPrice: 10,
          initialStockQuantity: 10,
          unit: 'Piece',
        }),
    ]);

    for (const res of checks) {
      expect(res.status).toBe(403);
    }

    const prodRes = await request(app)
      .get('/api/products')
      .set('Authorization', `Bearer ${salesmanToken}`);
    expect(prodRes.status).toBe(200);
    expect(prodRes.body.products.length).toBeGreaterThan(0);
    expect(prodRes.body.products[0].purchase_price).toBeUndefined();
  });

  it('3. Admin creates salesman2 and can deactivate/reactivate account', async () => {
    const createRes = await request(app)
      .post('/api/users/salesmen')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Bilal Khan',
        username: 'salesman2',
        password: 'Password@123',
        phone: '+91 90000 11111',
      });
    expect(createRes.status).toBe(201);
    const s2Id = createRes.body.salesman.id;

    const deactRes = await request(app)
      .patch(`/api/users/salesmen/${s2Id}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ isActive: false });
    expect(deactRes.status).toBe(200);

    const blockedLogin = await request(app)
      .post('/api/auth/login')
      .send({ username: 'salesman2', password: 'Password@123' });
    expect(blockedLogin.status).toBe(403);

    await request(app)
      .patch(`/api/users/salesmen/${s2Id}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ isActive: true });

    const okLogin = await request(app)
      .post('/api/auth/login')
      .send({ username: 'salesman2', password: 'Password@123' });
    expect(okLogin.status).toBe(200);
    salesman2Token = okLogin.body.token;
  });

  it('4. Admin creates & edits products, prevents duplicate code/barcode', async () => {
    const catRes = await request(app)
      .get('/api/categories')
      .set('Authorization', `Bearer ${adminToken}`);
    categoryId = catRes.body.categories[0].id;

    const createRes = await request(app)
      .post('/api/products')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'AL QASR Premium Gel Pen Set',
        categoryId,
        purchasePrice: 50,
        sellingPrice: 80,
        initialStockQuantity: 15,
        unit: 'Pack',
        barcode: '9998887776661',
        minStockAlert: 5,
      });
    expect(createRes.status).toBe(201);
    expect(createRes.body.product.product_code).toMatch(/^AQ-/);
    createdProductId = createRes.body.product.id;

    const dupRes = await request(app)
      .post('/api/products')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Duplicate Barcode Test',
        categoryId,
        purchasePrice: 10,
        sellingPrice: 20,
        initialStockQuantity: 5,
        unit: 'Piece',
        barcode: '9998887776661',
      });
    expect(dupRes.status).toBe(409);

    const editRes = await request(app)
      .put(`/api/products/${createdProductId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ sellingPrice: 85 });
    expect(editRes.status).toBe(200);
    expect(Number(editRes.body.product.selling_price)).toBe(85);
  });

  it('5. Stock In, Stock Out, Adjustment, and negative-stock prevention', async () => {
    const inRes = await request(app)
      .post('/api/stock/in')
      .set('Authorization', `Bearer ${salesmanToken}`)
      .send({ productId: createdProductId, quantity: 5, purchaseReference: 'PO-101' });
    expect(inRes.status).toBe(201);
    expect(inRes.body.movement.new_quantity).toBe(20);

    const outRes = await request(app)
      .post('/api/stock/out')
      .set('Authorization', `Bearer ${salesmanToken}`)
      .send({ productId: createdProductId, quantity: 2, reason: 'Damaged items' });
    expect(outRes.status).toBe(201);
    expect(outRes.body.movement.new_quantity).toBe(18);

    const negOutRes = await request(app)
      .post('/api/stock/out')
      .set('Authorization', `Bearer ${salesmanToken}`)
      .send({ productId: createdProductId, quantity: 999, reason: 'Missing items' });
    expect(negOutRes.status).toBe(400);

    const s1Mov = await request(app)
      .get('/api/stock/movements')
      .set('Authorization', `Bearer ${salesmanToken}`);
    const s2Mov = await request(app)
      .get('/api/stock/movements')
      .set('Authorization', `Bearer ${salesman2Token}`);
    expect(s1Mov.body.movements.length).toBeGreaterThanOrEqual(2);
    expect(s2Mov.body.movements.length).toBe(0);
  });

  it('6. POS Sale deducts stock, prevents excess discount, generates PDF, and triggers non-duplicate low-stock alert', async () => {
    const badDiscRes = await request(app)
      .post('/api/sales')
      .set('Authorization', `Bearer ${salesmanToken}`)
      .send({
        paymentMethod: 'CASH',
        discountPercent: 50,
        items: [{ productId: createdProductId, quantity: 1 }],
      });
    expect(badDiscRes.status).toBe(403);

    const saleRes = await request(app)
      .post('/api/sales')
      .set('Authorization', `Bearer ${salesmanToken}`)
      .send({
        customerName: 'Amina Stationery Buyer',
        paymentMethod: 'UPI',
        paymentReference: 'UPI-554433',
        discountPercent: 10,
        items: [{ productId: createdProductId, quantity: 14 }],
      });
    expect(saleRes.status).toBe(201);
    createdSaleId = saleRes.body.sale.id;

    const detailRes = await request(app)
      .get(`/api/sales/${createdSaleId}`)
      .set('Authorization', `Bearer ${salesmanToken}`);
    expect(detailRes.status).toBe(200);
    createdSaleItemId = detailRes.body.items[0].id;

    const forbiddenSale = await request(app)
      .get(`/api/sales/${createdSaleId}`)
      .set('Authorization', `Bearer ${salesman2Token}`);
    expect(forbiddenSale.status).toBe(403);

    const sale2Res = await request(app)
      .post('/api/sales')
      .set('Authorization', `Bearer ${salesmanToken}`)
      .send({
        paymentMethod: 'CASH',
        items: [{ productId: createdProductId, quantity: 1 }],
      });
    expect(sale2Res.status).toBe(201);

    const notifCount = await queryOne<{ cnt: number }>(
      `SELECT COUNT(*) AS cnt FROM notifications
       WHERE product_id = ? AND type = 'LOW_STOCK' AND is_resolved = 0`,
      [createdProductId]
    );
    expect(Number(notifCount?.cnt)).toBe(1);

    const pdfRes = await request(app)
      .get(`/api/sales/${createdSaleId}/invoice-pdf`)
      .set('Authorization', `Bearer ${salesmanToken}`);
    expect(pdfRes.status).toBe(200);
    expect(pdfRes.headers['content-type']).toContain('application/pdf');
  });

  it('7. Concurrent POS stock updates prevent overselling / negative stock', async () => {
    const [r1, r2] = await Promise.all([
      request(app)
        .post('/api/sales')
        .set('Authorization', `Bearer ${salesmanToken}`)
        .send({ paymentMethod: 'CASH', items: [{ productId: createdProductId, quantity: 2 }] }),
      request(app)
        .post('/api/sales')
        .set('Authorization', `Bearer ${salesman2Token}`)
        .send({ paymentMethod: 'CASH', items: [{ productId: createdProductId, quantity: 2 }] }),
    ]);

    const statuses = [r1.status, r2.status].sort();
    expect(statuses).toEqual([201, 400]);

    const prodCheck = await request(app)
      .get(`/api/products/${createdProductId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(prodCheck.body.product.stock_quantity).toBe(1);
  });

  it('8. Admin processes partial return, restores stock, and preserves historical product safeguard', async () => {
    const retRes = await request(app)
      .post(`/api/sales/${createdSaleId}/returns`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        reason: 'Customer bought extra packs',
        refundMethod: 'CASH',
        restockItems: true,
        items: [{ saleItemId: createdSaleItemId, quantity: 2 }],
      });
    expect(retRes.status).toBe(201);

    const prodCheck = await request(app)
      .get(`/api/products/${createdProductId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(prodCheck.body.product.stock_quantity).toBe(3);

    const delRes = await request(app)
      .delete(`/api/products/${createdProductId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(delRes.status).toBe(409);
  });

  it('9. Admin reports, exports (CSV/XLSX/PDF), and activity logs work accurately', async () => {
    const [finRes, csvRes, xlsxRes, pdfRes, logsRes] = await Promise.all([
      request(app).get('/api/reports/financial').set('Authorization', `Bearer ${adminToken}`),
      request(app).get('/api/reports/export?type=sales&format=csv').set('Authorization', `Bearer ${adminToken}`),
      request(app).get('/api/reports/export?type=inventory&format=xlsx').set('Authorization', `Bearer ${adminToken}`),
      request(app).get('/api/reports/export?type=financial&format=pdf').set('Authorization', `Bearer ${adminToken}`),
      request(app).get('/api/activity').set('Authorization', `Bearer ${adminToken}`),
    ]);

    expect(finRes.status).toBe(200);
    expect(finRes.body.financial.totalSalesRevenue).toBeGreaterThan(0);
    expect(finRes.body.financial.returns).toBeGreaterThan(0);

    expect(csvRes.status).toBe(200);
    expect(csvRes.headers['content-type']).toContain('text/csv');

    expect(xlsxRes.status).toBe(200);
    expect(xlsxRes.headers['content-type']).toContain('spreadsheetml');

    expect(pdfRes.status).toBe(200);
    expect(pdfRes.headers['content-type']).toContain('application/pdf');

    expect(logsRes.status).toBe(200);
    expect(logsRes.body.logs.length).toBeGreaterThan(5);
  });
});
