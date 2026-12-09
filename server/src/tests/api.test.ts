import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { execute, pool, queryOne } from '../db/pool.js';
import { seedDatabase } from '../db/seed.js';
import { resetDeveloperSchemaCache } from '../services/developerSchema.js';

const app = createApp();

let adminToken = '';
let staffToken = '';
let staff2Token = '';
let testProductId = 0;
let secondProductId = 0;

beforeAll(async () => {
  process.env.SEED_SAMPLE_DATA = 'true';
  resetDeveloperSchemaCache();
  await execute('SET FOREIGN_KEY_CHECKS = 0');
  const tables = [
    'push_subscriptions',
    'notification_reads',
    'notifications',
    'notification_attachments',
    'activity_logs',
    'daily_count_items',
    'daily_counts',
    'stock_movements',
    'products',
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

describe('AL QASR Stock Updation System Integration Tests', () => {
  it('1. Login and role access (ADMIN and STAFF)', async () => {
    const badRes = await request(app)
      .post('/api/auth/login')
      .send({ username: 'admin', password: 'WrongPassword' });
    expect(badRes.status).toBe(401);

    const adminRes = await request(app)
      .post('/api/auth/login')
      .send({ username: 'admin', password: process.env.SEED_ADMIN_PASSWORD || 'AlQasrAdmin@2026' });
    expect(adminRes.status).toBe(200);
    expect(adminRes.body.user.role).toBe('ADMIN');
    adminToken = adminRes.body.token;

    const staffRes = await request(app)
      .post('/api/auth/login')
      .send({ username: 'staff1', password: process.env.SEED_STAFF_PASSWORD || 'Staff@2026' });
    expect(staffRes.status).toBe(200);
    expect(staffRes.body.user.role).toBe('STAFF');
    staffToken = staffRes.body.token;

    // Staff blocked from Admin-only endpoints
    const forbidden = await Promise.all([
      request(app).get('/api/dashboard/admin').set('Authorization', `Bearer ${staffToken}`),
      request(app).get('/api/users/staff').set('Authorization', `Bearer ${staffToken}`),
      request(app).get('/api/reports/stock-status').set('Authorization', `Bearer ${staffToken}`),
      request(app).get('/api/activity').set('Authorization', `Bearer ${staffToken}`),
      request(app).get('/api/settings').set('Authorization', `Bearer ${staffToken}`),
      request(app)
        .post('/api/products')
        .set('Authorization', `Bearer ${staffToken}`)
        .send({
          name: 'Blocked Product',
          unit: 'pcs',
          sellingPrice: 10,
          stockQuantity: 5,
          minStockAlert: 2,
          requiredStock: 10,
        }),
    ]);
    for (const r of forbidden) {
      expect(r.status).toBe(403);
    }

    // Admin creates staff2, deactivates -> login blocked, reactivates -> login works
    const s2Create = await request(app)
      .post('/api/users/staff')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Bilal Khan', username: 'staff2', password: 'Password@123' });
    expect(s2Create.status).toBe(201);
    const s2Id = s2Create.body.staff.id;

    await request(app)
      .patch(`/api/users/staff/${s2Id}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ isActive: false });

    const blocked = await request(app)
      .post('/api/auth/login')
      .send({ username: 'staff2', password: 'Password@123' });
    expect(blocked.status).toBe(403);

    await request(app)
      .patch(`/api/users/staff/${s2Id}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ isActive: true });

    const s2Login = await request(app)
      .post('/api/auth/login')
      .send({ username: 'staff2', password: 'Password@123' });
    expect(s2Login.status).toBe(200);
    staff2Token = s2Login.body.token;
  });

  it('2. Product add/edit: unique name (case-insensitive) & requiredStock >= minStockAlert', async () => {
    const invalidTarget = await request(app)
      .post('/api/products')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Invalid Target Product',
        unit: 'pcs',
        sellingPrice: 50,
        stockQuantity: 10,
        minStockAlert: 15,
        requiredStock: 10,
      });
    expect(invalidTarget.status).toBe(400);

    const createRes = await request(app)
      .post('/api/products')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'AL QASR Test Gel Pen',
        unit: 'box',
        sellingPrice: 100,
        stockQuantity: 12,
        minStockAlert: 5,
        requiredStock: 20,
      });
    expect(createRes.status).toBe(201);
    testProductId = createRes.body.product.id;

    // Duplicate name (case-insensitive) rejected
    const dupRes = await request(app)
      .post('/api/products')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'al qasr test gel pen',
        unit: 'box',
        sellingPrice: 100,
        stockQuantity: 5,
        minStockAlert: 2,
        requiredStock: 10,
      });
    expect(dupRes.status).toBe(409);

    const create2 = await request(app)
      .post('/api/products')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'AL QASR Test Marker',
        unit: 'pack',
        sellingPrice: 80,
        stockQuantity: 10,
        minStockAlert: 4,
        requiredStock: 15,
      });
    expect(create2.status).toBe(201);
    secondProductId = create2.body.product.id;

    const editRes = await request(app)
      .put(`/api/products/${testProductId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ sellingPrice: 120 });
    expect(editRes.status).toBe(200);
    expect(Number(editRes.body.product.selling_price)).toBe(120);
  });

  it('3. Stock In, Stock Out, Adjust (all reasons), negative-stock block & bulk rollback', async () => {
    const inRes = await request(app)
      .post('/api/stock/in')
      .set('Authorization', `Bearer ${staffToken}`)
      .send({
        productId: testProductId,
        quantity: 8,
        supplierName: 'National Paper Mart',
        notes: 'Delivered',
      });
    expect(inRes.status).toBe(201);
    expect(inRes.body.movement.new_quantity).toBe(20);
    expect(inRes.body.movement.supplier_name).toBe('National Paper Mart');

    const outRes = await request(app)
      .post('/api/stock/out')
      .set('Authorization', `Bearer ${staffToken}`)
      .send({ productId: testProductId, quantity: 5, notes: 'Issued to display' });
    expect(outRes.status).toBe(201);
    expect(outRes.body.movement.new_quantity).toBe(15);

    // Negative stock blocked
    const negRes = await request(app)
      .post('/api/stock/out')
      .set('Authorization', `Bearer ${staffToken}`)
      .send({ productId: testProductId, quantity: 999 });
    expect(negRes.status).toBe(400);

    // Adjust with every allowed reason
    const reasons = [
      'Damaged items',
      'Missing items',
      'Physical stock mismatch',
      'Counting errors',
      'Other',
    ];
    let expectedQty = 15;
    for (const r of reasons) {
      expectedQty -= 1;
      const adj = await request(app)
        .post('/api/stock/adjust')
        .set('Authorization', `Bearer ${staffToken}`)
        .send({ productId: testProductId, newQuantity: expectedQty, reason: r });
      expect(adj.status).toBe(201);
      expect(adj.body.movement.reason).toBe(r);
    }
    expect(expectedQty).toBe(10);

    // Bulk update rollback test: first line valid (+5 on secondProductId), second line invalid (Stock Out 999 on testProductId)
    const badBulk = await request(app)
      .post('/api/stock/bulk')
      .set('Authorization', `Bearer ${staffToken}`)
      .send({
        items: [
          { movementType: 'STOCK_IN', productId: secondProductId, quantity: 5 },
          { movementType: 'STOCK_OUT', productId: testProductId, quantity: 999 },
        ],
      });
    expect(badBulk.status).toBe(400);

    // Verify secondProductId stock remained 10 (rolled back!)
    const p2Check = await request(app)
      .get(`/api/products/${secondProductId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(p2Check.body.product.stock_quantity).toBe(10);
  });

  it('4. Low/Out-of-stock alert creation (no duplicates) & auto-resolve + Needed List', async () => {
    // Reduce testProductId from 10 -> 4 (<= minStockAlert 5) -> triggers 1 LOW_STOCK alert
    await request(app)
      .post('/api/stock/out')
      .set('Authorization', `Bearer ${staffToken}`)
      .send({ productId: testProductId, quantity: 6 });

    // Reduce again 4 -> 2 -> still LOW_STOCK, must remain 1 unresolved alert
    await request(app)
      .post('/api/stock/out')
      .set('Authorization', `Bearer ${staffToken}`)
      .send({ productId: testProductId, quantity: 2 });

    const lowNotifs = await queryOne<{ cnt: number }>(
      `SELECT COUNT(*) AS cnt FROM notifications WHERE product_id = ? AND type = 'LOW_STOCK' AND is_resolved = 0`,
      [testProductId]
    );
    expect(Number(lowNotifs?.cnt)).toBe(1);

    // Needed List check: testProductId (stock 2, min 5, req 20, price 120) => qtyToBuy 18, estCost 2160
    const neededRes = await request(app)
      .get('/api/needed-list')
      .set('Authorization', `Bearer ${staffToken}`);
    expect(neededRes.status).toBe(200);
    const neededItem = neededRes.body.items.find(
      (i: { id: number }) => i.id === testProductId
    );
    expect(neededItem).toBeTruthy();
    expect(neededItem.quantity_to_buy).toBe(18);
    expect(neededItem.estimated_cost).toBe(2160);

    // PDF & Excel exports on Needed List
    const [pdfRes, xlsxRes] = await Promise.all([
      request(app).get('/api/needed-list/export?format=pdf').set('Authorization', `Bearer ${staffToken}`),
      request(app).get('/api/needed-list/export?format=xlsx').set('Authorization', `Bearer ${staffToken}`),
    ]);
    expect(pdfRes.status).toBe(200);
    expect(pdfRes.headers['content-type']).toContain('application/pdf');
    expect(xlsxRes.status).toBe(200);
    expect(xlsxRes.headers['content-type']).toContain('spreadsheetml');

    // Restock testProductId +10 (2 -> 12 > min 5) -> LOW_STOCK auto-resolves
    await request(app)
      .post('/api/stock/in')
      .set('Authorization', `Bearer ${staffToken}`)
      .send({ productId: testProductId, quantity: 10 });

    const resolvedCheck = await queryOne<{ cnt: number }>(
      `SELECT COUNT(*) AS cnt FROM notifications WHERE product_id = ? AND type = 'LOW_STOCK' AND is_resolved = 0`,
      [testProductId]
    );
    expect(Number(resolvedCheck?.cnt)).toBe(0);
  });

  it('5. Daily count endpoints are removed for Admin and Staff', async () => {
    const [adminRes, staffRes] = await Promise.all([
      request(app).get('/api/daily-counts/today').set('Authorization', `Bearer ${adminToken}`),
      request(app).get('/api/daily-counts/today').set('Authorization', `Bearer ${staffToken}`),
    ]);
    expect(adminRes.status).toBe(404);
    expect(staffRes.status).toBe(404);

    // Ensure settings save still works without dailyCountReminderTime
    const setRes = await request(app)
      .put('/api/settings')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        shopName: 'AL QASR',
        defaultMinStock: 10,
        currencySymbol: '₹',
        unitsList: ['pcs', 'box', 'pack'],
      });
    expect(setRes.status).toBe(200);
  });

  it('6. Movement history visibility per role, product delete deactivation safeguard, reports & activity logs', async () => {
    // Staff1 sees own movements; Staff2 (who never updated stock) sees 0 movements
    const [s1Mov, s2Mov, adminMov] = await Promise.all([
      request(app).get('/api/stock/movements').set('Authorization', `Bearer ${staffToken}`),
      request(app).get('/api/stock/movements').set('Authorization', `Bearer ${staff2Token}`),
      request(app).get('/api/stock/movements').set('Authorization', `Bearer ${adminToken}`),
    ]);
    expect(s1Mov.body.movements.length).toBeGreaterThan(3);
    expect(s2Mov.body.movements.length).toBe(0);
    expect(adminMov.body.movements.length).toBeGreaterThanOrEqual(s1Mov.body.movements.length);

    // Deleting a product that has movement history deactivates instead of erasing history
    const delWithMov = await request(app)
      .delete(`/api/products/${testProductId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(delWithMov.status).toBe(200);
    expect(delWithMov.body.deactivated).toBe(true);

    const checkProd = await request(app)
      .get(`/api/products/${testProductId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(checkProd.body.product.is_active).toBe(false);

    // Admin reports, exports, sync stamps, and paginated activity logs
    const syncBefore = await request(app)
      .get('/api/sync')
      .set('Authorization', `Bearer ${staffToken}`);
    expect(syncBefore.status).toBe(200);
    expect(syncBefore.body.versions.products).toBeTruthy();

    const [damagedRep, csvRep, pdfRep, xlsxRep, actRes] = await Promise.all([
      request(app).get('/api/reports/damaged-missing').set('Authorization', `Bearer ${adminToken}`),
      request(app).get('/api/reports/export?type=movements&format=csv').set('Authorization', `Bearer ${adminToken}`),
      request(app).get('/api/reports/export?type=needed&format=pdf').set('Authorization', `Bearer ${adminToken}`),
      request(app).get('/api/reports/export?type=stock-status&format=xlsx').set('Authorization', `Bearer ${adminToken}`),
      request(app).get('/api/activity?page=1&limit=10').set('Authorization', `Bearer ${adminToken}`),
    ]);

    expect(damagedRep.status).toBe(200);
    expect(damagedRep.body.items.length).toBeGreaterThanOrEqual(2);
    expect(csvRep.status).toBe(200);
    expect(pdfRep.status).toBe(200);
    expect(xlsxRep.status).toBe(200);
    expect(actRes.status).toBe(200);
    expect(actRes.body.logs.length).toBeGreaterThan(0);
    expect(actRes.body.total).toBeGreaterThan(0);

    // Staff full CRUD: edit username, delete staff with history (deactivates), delete unused staff (hard delete)
    const tempStaff = await request(app)
      .post('/api/users/staff')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Temp Helper', username: 'temp_helper', password: 'Password@123' });
    expect(tempStaff.status).toBe(201);
    const tempId = tempStaff.body.staff.id;

    const editStaff = await request(app)
      .patch(`/api/users/staff/${tempId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Temp Helper Updated', username: 'temp_helper_v2' });
    expect(editStaff.status).toBe(200);
    expect(editStaff.body.staff.username).toBe('temp_helper_v2');

    const hardDelStaff = await request(app)
      .delete(`/api/users/staff/${tempId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(hardDelStaff.status).toBe(200);
    expect(hardDelStaff.body.deleted).toBe(true);

    // Deleting staff1 (who has movement history) deactivates instead of erasing audit trail
    const staffListRes = await request(app)
      .get('/api/users/staff')
      .set('Authorization', `Bearer ${adminToken}`);
    const s1 = staffListRes.body.staff.find((s: { username: string }) => s.username === 'staff1');
    const softDelStaff = await request(app)
      .delete(`/api/users/staff/${s1.id}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(softDelStaff.status).toBe(200);
    expect(softDelStaff.body.deactivated).toBe(true);
  });

  it('7. Developer notifications, PDF/image user manual uploads, role isolation & push subscriptions', async () => {
    const devSecret = process.env.DEVELOPER_SECRET || 'test-developer-secret-al-qasr';

    // Invalid developer secret rejected
    const badVerify = await request(app)
      .post('/api/developer/verify')
      .set('x-developer-secret', 'wrong-secret');
    expect(badVerify.status).toBe(401);

    const okVerify = await request(app)
      .post('/api/developer/verify')
      .set('x-developer-secret', devSecret);
    expect(okVerify.status).toBe(200);
    expect(okVerify.body.ok).toBe(true);

    // Upload a PDF User Manual targeted to ALL
    const pdfRes = await request(app)
      .post('/api/developer/notifications')
      .set('x-developer-secret', devSecret)
      .field('title', 'AL QASR Quick Start Guide')
      .field('message', 'Read the attached PDF manual for stock update steps.')
      .field('targetRole', 'ALL')
      .field('severity', 'INFO')
      .field('isManual', 'true')
      .attach('file', Buffer.from('%PDF-1.4\n%AL-QASR TEST\n'), {
        filename: 'manual.pdf',
        contentType: 'application/pdf',
      });
    expect(pdfRes.status).toBe(201);
    const manualNotifId = pdfRes.body.notification.id;
    const manualAttId = pdfRes.body.notification.attachment_id;
    expect(manualAttId).toBeGreaterThan(0);

    // Staff sees the manual and can download PDF bytes
    const [staffManuals, staffAttDownload] = await Promise.all([
      request(app).get('/api/notifications/manuals').set('Authorization', `Bearer ${staff2Token}`),
      request(app)
        .get(`/api/notifications/attachments/${manualAttId}`)
        .set('Authorization', `Bearer ${staff2Token}`),
    ]);
    expect(staffManuals.status).toBe(200);
    expect(staffManuals.body.manuals.some((m: { attachment_id: number }) => m.attachment_id === manualAttId)).toBe(true);
    expect(staffAttDownload.status).toBe(200);
    expect(staffAttDownload.headers['content-type']).toContain('application/pdf');

    // Admin-only image update cannot be accessed by staff
    const adminOnlyRes = await request(app)
      .post('/api/developer/notifications')
      .set('x-developer-secret', devSecret)
      .field('title', 'Admin Only Screenshot')
      .field('message', 'Admin setup guide image')
      .field('targetRole', 'ADMIN')
      .field('severity', 'SUCCESS')
      .field('isManual', 'false')
      .attach('file', Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), {
        filename: 'guide.png',
        contentType: 'image/png',
      });
    expect(adminOnlyRes.status).toBe(201);
    const adminAttId = adminOnlyRes.body.notification.attachment_id;

    const staffBlockedAtt = await request(app)
      .get(`/api/notifications/attachments/${adminAttId}`)
      .set('Authorization', `Bearer ${staff2Token}`);
    expect(staffBlockedAtt.status).toBe(403);

    const adminAllowedAtt = await request(app)
      .get(`/api/notifications/attachments/${adminAttId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminAllowedAtt.status).toBe(200);

    // Web Push subscription endpoints work
    const subRes = await request(app)
      .post('/api/notifications/push-subscribe')
      .set('Authorization', `Bearer ${staff2Token}`)
      .send({
        endpoint: 'https://fcm.googleapis.com/fcm/send/sample-endpoint-123',
        keys: { p256dh: 'BTestKey1234567890', auth: 'Auth123456' },
      });
    expect(subRes.status).toBe(200);

    const unsubRes = await request(app)
      .post('/api/notifications/push-unsubscribe')
      .set('Authorization', `Bearer ${staff2Token}`)
      .send({ endpoint: 'https://fcm.googleapis.com/fcm/send/sample-endpoint-123' });
    expect(unsubRes.status).toBe(200);

    // Developer delete removes notification & attachment
    const delDev = await request(app)
      .delete(`/api/developer/notifications/${manualNotifId}`)
      .set('x-developer-secret', devSecret);
    expect(delDev.status).toBe(200);
  });
});
