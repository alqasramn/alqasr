import bcrypt from 'bcryptjs';
import { pool, withTransaction } from './pool.js';
import { runMigrations } from './migrate.js';

const DEFAULT_UNITS = ['pcs', 'box', 'pack', 'dozen', 'ream', 'set', 'roll', 'bottle', 'bundle'];

const SAMPLE_PRODUCTS = [
  // Healthy in-stock items
  { name: 'Classmate Long Notebook 180 Pages', unit: 'pcs', sellingPrice: 60, stock: 120, min: 20, req: 150 },
  { name: 'Navneet A4 Spiral Register 300 Pages', unit: 'pcs', sellingPrice: 135, stock: 45, min: 15, req: 60 },
  { name: 'Reynolds Trimax Blue Gel Pen', unit: 'pcs', sellingPrice: 55, stock: 85, min: 25, req: 120 },
  { name: 'Cello Butterflow Ball Pen (Pack of 10)', unit: 'pack', sellingPrice: 110, stock: 34, min: 10, req: 50 },
  { name: 'JK Copier A4 Paper 75 GSM (500 Sheets)', unit: 'ream', sellingPrice: 295, stock: 54, min: 15, req: 80 },
  { name: 'Doms Dust-Free Eraser (Box of 20)', unit: 'box', sellingPrice: 100, stock: 28, min: 8, req: 40 },
  { name: 'Camlin Artists Acrylic Color Set (12 Shades)', unit: 'set', sellingPrice: 250, stock: 22, min: 6, req: 30 },
  { name: 'Faber-Castell Mathematical Geometry Box', unit: 'pcs', sellingPrice: 165, stock: 26, min: 8, req: 35 },
  { name: 'Zipper Canvas Pencil Pouch', unit: 'pcs', sellingPrice: 145, stock: 35, min: 10, req: 45 },
  { name: 'Camlin Whiteboard Marker Assorted (Pack of 4)', unit: 'pack', sellingPrice: 120, stock: 40, min: 10, req: 50 },
  { name: '3M Post-it Sticky Notes 3x3 (Pack of 12)', unit: 'pack', sellingPrice: 220, stock: 18, min: 6, req: 30 },
  { name: 'Fevicol MR Craft Adhesive 100g', unit: 'bottle', sellingPrice: 45, stock: 42, min: 12, req: 60 },
  { name: 'Scotch Transparent Tape 1 inch', unit: 'roll', sellingPrice: 35, stock: 60, min: 15, req: 80 },
  { name: 'Natraj 15cm Plastic Scale (Dozen)', unit: 'dozen', sellingPrice: 72, stock: 16, min: 5, req: 24 },
  { name: 'Classmate Drawing Book 40 Pages', unit: 'pcs', sellingPrice: 50, stock: 55, min: 15, req: 75 },

  // Low-stock items (0 < stock <= min)
  { name: 'Apsara Platinum Extra Dark Pencils (Box of 10)', unit: 'box', sellingPrice: 65, stock: 8, min: 12, req: 35 },
  { name: 'Solo Lever Arch Box File Foolscap', unit: 'pcs', sellingPrice: 160, stock: 6, min: 10, req: 30 },
  { name: 'Uni-ball Eye Fine Black Roller Pen', unit: 'pcs', sellingPrice: 70, stock: 9, min: 15, req: 50 },
  { name: 'Kangaro No. 10 Stapler Pins (Box of 20)', unit: 'box', sellingPrice: 140, stock: 4, min: 8, req: 25 },
  { name: 'Doms Wax Crayons 24 Shades', unit: 'box', sellingPrice: 90, stock: 5, min: 10, req: 30 },
  { name: 'Casio MJ-12D Desktop Calculator', unit: 'pcs', sellingPrice: 520, stock: 2, min: 5, req: 12 },

  // Out-of-stock items (stock = 0)
  { name: 'Kangaro HD-10D Compact Stapler', unit: 'pcs', sellingPrice: 110, stock: 0, min: 10, req: 25 },
  { name: 'Pilot V5 Hi-Tecpoint Blue Pen', unit: 'pcs', sellingPrice: 80, stock: 0, min: 12, req: 40 },
  { name: 'Chart Paper Assorted Colors (Bundle of 50)', unit: 'bundle', sellingPrice: 180, stock: 0, min: 6, req: 20 },
  { name: 'Faber-Castell Highlighter Set (Pack of 5)', unit: 'pack', sellingPrice: 150, stock: 0, min: 8, req: 25 },
];

export async function seedDatabase(): Promise<void> {
  await runMigrations();

  await withTransaction(async (db) => {
    await db.execute(
      `INSERT IGNORE INTO roles (name, description) VALUES
       ('ADMIN', 'Shop Owner with complete access to AL QASR stock management'),
       ('STAFF', 'Shop staff authorized for stock updates, daily counts, and needed list')`
    );

    const roles = await db.query<{ id: number; name: string }>('SELECT id, name FROM roles');
    const roleMap = new Map(roles.map((r) => [r.name, r.id]));

    await db.execute(
      `INSERT IGNORE INTO shop_settings (
         id, shop_name, address, phone, default_min_stock, currency_symbol, units_list, daily_count_reminder_time
       ) VALUES (
         1,
         'AL QASR',
         'Main Market Road, Stationery Complex',
         '+91 98765 43210',
         10,
         '₹',
         ?,
         '18:00'
       )`,
      [JSON.stringify(DEFAULT_UNITS)]
    );

    const adminPassword = process.env.SEED_ADMIN_PASSWORD || 'AlQasrAdmin@2026';
    const adminHash = await bcrypt.hash(adminPassword, 10);
    await db.execute(
      `INSERT IGNORE INTO users (role_id, name, username, email, phone, password_hash, is_active)
       VALUES (?, ?, ?, ?, ?, ?, 1)`,
      [roleMap.get('ADMIN'), 'AL QASR Owner', 'admin', 'owner@alqasr.local', '+91 98765 00001', adminHash]
    );

    const adminRow = await db.queryOne<{ id: number }>('SELECT id FROM users WHERE username = ?', ['admin']);
    const adminId = adminRow!.id;

    // Sample staff, 25 stationery products, and sample movements are opt-in (for dev demos / tests)
    if (process.env.SEED_SAMPLE_DATA === 'true') {
      const staffPassword = process.env.SEED_STAFF_PASSWORD || 'Staff@2026';
      const staffHash = await bcrypt.hash(staffPassword, 10);
      await db.execute(
        `INSERT IGNORE INTO users (role_id, name, username, email, phone, password_hash, is_active)
         VALUES (?, ?, ?, ?, ?, ?, 1)`,
        [roleMap.get('STAFF'), 'Tariq Ahmed', 'staff1', 'tariq@alqasr.local', '+91 98765 00002', staffHash]
      );

      const staffRow = await db.queryOne<{ id: number }>('SELECT id FROM users WHERE username = ?', ['staff1']);
      const staffId = staffRow!.id;

      const prodCount = await db.queryOne<{ cnt: number }>('SELECT COUNT(*) AS cnt FROM products');
      if (Number(prodCount?.cnt || 0) === 0) {
        const seededIds: Array<{ id: number; name: string; unit: string; stock: number }> = [];

        for (const p of SAMPLE_PRODUCTS) {
          const res = await db.execute(
            `INSERT INTO products (
              name, unit, selling_price, stock_quantity, min_stock_alert, required_stock, is_active, created_by
            ) VALUES (?, ?, ?, ?, ?, ?, 1, ?)`,
            [p.name, p.unit, p.sellingPrice, p.stock, p.min, p.req, adminId]
          );
          const productId = res.insertId;
          seededIds.push({ id: productId, name: p.name, unit: p.unit, stock: p.stock });

          if (p.stock === 0) {
            await db.execute(
              `INSERT INTO notifications (
                type, title, message, severity, product_id, entity_type, entity_id, target_role, created_by
              ) VALUES ('OUT_OF_STOCK', ?, ?, 'CRITICAL', ?, 'PRODUCT', ?, 'ALL', ?)`,
              [
                `Out of stock: ${p.name}`,
                `${p.name} has 0 ${p.unit} remaining in stock (target: ${p.req}).`,
                productId,
                String(productId),
                adminId,
              ]
            );
          } else if (p.stock <= p.min) {
            await db.execute(
              `INSERT INTO notifications (
                type, title, message, severity, product_id, entity_type, entity_id, target_role, created_by
              ) VALUES ('LOW_STOCK', ?, ?, 'WARNING', ?, 'PRODUCT', ?, 'ALL', ?)`,
              [
                `Low stock alert: ${p.name}`,
                `${p.name} is down to ${p.stock} ${p.unit} (minimum: ${p.min}, target: ${p.req}).`,
                productId,
                String(productId),
                adminId,
              ]
            );
          }
        }

        if (seededIds.length >= 3) {
          const first = seededIds[0];
          const second = seededIds[1];
          const lowItem = seededIds[15];

          await db.execute(
            `INSERT INTO stock_movements (
              product_id, previous_quantity, quantity_changed, new_quantity,
              movement_type, reason, supplier_name, notes, user_id, user_role
            ) VALUES
            (?, ?, 40, ?, 'STOCK_IN', 'Stock received', 'National Paper Mart', 'Morning restock delivery', ?, 'ADMIN'),
            (?, ?, -5, ?, 'STOCK_OUT', 'Stock issued', NULL, 'Bulk counter dispatch', ?, 'STAFF'),
            (?, ?, -2, ?, 'ADJUSTMENT', 'Damaged items', NULL, 'Water-damaged cover boxes', ?, 'STAFF')`,
            [
              first.id,
              Math.max(0, first.stock - 40),
              first.stock,
              adminId,
              second.id,
              second.stock + 5,
              second.stock,
              staffId,
              lowItem.id,
              lowItem.stock + 2,
              lowItem.stock,
              staffId,
            ]
          );
        }
      }
    }
  });
}

if (process.argv[1] && process.argv[1].endsWith('seed.ts')) {
  seedDatabase()
    .then(async () => {
      console.log('TiDB stock-only seed completed successfully');
      await pool.end();
    })
    .catch(async (err) => {
      console.error('Seed failed:', err);
      await pool.end();
      process.exit(1);
    });
}
