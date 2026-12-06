import bcrypt from 'bcryptjs';
import { pool, withTransaction } from './pool.js';
import { runMigrations } from './migrate.js';

const DEFAULT_CATEGORIES = [
  { name: 'Notebooks and Registers', description: 'Spiral notebooks, ruled registers, diaries, and ledgers' },
  { name: 'Pens and Pencils', description: 'Ballpoint, gel, fountain pens, mechanical pencils, and refills' },
  { name: 'Erasers and Sharpeners', description: 'Dust-free erasers, blade sharpeners, and correction tapes' },
  { name: 'Paper and Files', description: 'A4 copier reams, box files, lever arch folders, and envelopes' },
  { name: 'Art and Craft Materials', description: 'Sketchbooks, acrylic paints, brushes, crayons, and craft paper' },
  { name: 'School Supplies', description: 'Geometry boxes, rulers, lunch boxes, water bottles, and labels' },
  { name: 'Office Supplies', description: 'Staplers, binders, sticky notes, tape dispensers, and calculators' },
  { name: 'Bags and Accessories', description: 'School backpacks, pencil pouches, laptop sleeves, and ID holders' },
  { name: 'Other Stationery Items', description: 'Gift wrap, ribbons, whiteboards, markers, and miscellaneous' },
];

const STARTER_PRODUCTS = [
  {
    category: 'Notebooks and Registers',
    name: 'Classmate Long Notebook 180 Pages',
    productCode: 'AQ-NB-001',
    barcode: '8902519001011',
    brand: 'Classmate',
    unit: 'Piece',
    purchasePrice: 42,
    sellingPrice: 60,
    stockQuantity: 120,
    minStockAlert: 20,
    description: 'Single-line ruled long register with soft cover',
  },
  {
    category: 'Notebooks and Registers',
    name: 'A4 Spiral Bound Notebook 300 Pages',
    productCode: 'AQ-NB-002',
    barcode: '8902519001028',
    brand: 'Navneet',
    unit: 'Piece',
    purchasePrice: 95,
    sellingPrice: 135,
    stockQuantity: 45,
    minStockAlert: 12,
    description: 'Heavy-duty spiral notebook with 70 GSM bright paper',
  },
  {
    category: 'Pens and Pencils',
    name: 'Reynolds Trimax Blue Gel Pen',
    productCode: 'AQ-PN-001',
    barcode: '8901875002014',
    brand: 'Reynolds',
    unit: 'Piece',
    purchasePrice: 38,
    sellingPrice: 55,
    stockQuantity: 85,
    minStockAlert: 15,
    description: 'Waterproof liquid ink rollerball gel pen',
  },
  {
    category: 'Pens and Pencils',
    name: 'Apsara Platinum Extra Dark Pencils (Box of 10)',
    productCode: 'AQ-PN-002',
    barcode: '8901324002029',
    brand: 'Apsara',
    unit: 'Box',
    purchasePrice: 45,
    sellingPrice: 65,
    stockQuantity: 8,
    minStockAlert: 10,
    description: 'Pack of 10 extra dark graphite pencils with free eraser and sharpener',
  },
  {
    category: 'Erasers and Sharpeners',
    name: 'Doms Dust-Free Eraser (Pack of 20)',
    productCode: 'AQ-ER-001',
    barcode: '8906073003017',
    brand: 'Doms',
    unit: 'Box',
    purchasePrice: 68,
    sellingPrice: 100,
    stockQuantity: 30,
    minStockAlert: 8,
    description: 'Soft non-toxic dust-free erasers',
  },
  {
    category: 'Paper and Files',
    name: 'JK Copier A4 Paper 75 GSM (500 Sheets)',
    productCode: 'AQ-PF-001',
    barcode: '8901425004019',
    brand: 'JK Paper',
    unit: 'Ream',
    purchasePrice: 235,
    sellingPrice: 295,
    stockQuantity: 54,
    minStockAlert: 15,
    description: 'High-brightness multipurpose office A4 printing ream',
  },
  {
    category: 'Paper and Files',
    name: 'Solo Lever Arch Box File Foolscap',
    productCode: 'AQ-PF-002',
    barcode: '8904106004026',
    brand: 'Solo',
    unit: 'Piece',
    purchasePrice: 110,
    sellingPrice: 160,
    stockQuantity: 6,
    minStockAlert: 10,
    description: 'Durable laminated board box file with metal clip',
  },
  {
    category: 'Art and Craft Materials',
    name: 'Camlin Artists Acrylic Color Set (12 Shades)',
    productCode: 'AQ-AC-001',
    barcode: '8901425005016',
    brand: 'Camlin',
    unit: 'Set',
    purchasePrice: 185,
    sellingPrice: 250,
    stockQuantity: 22,
    minStockAlert: 6,
    description: 'Vibrant water-resistant acrylic tubes for canvas and craft',
  },
  {
    category: 'School Supplies',
    name: 'Faber-Castell Mathematical Geometry Box',
    productCode: 'AQ-SC-001',
    barcode: '8901425006013',
    brand: 'Faber-Castell',
    unit: 'Piece',
    purchasePrice: 115,
    sellingPrice: 165,
    stockQuantity: 28,
    minStockAlert: 8,
    description: 'Precision metal compass, divider, protractor, and set squares',
  },
  {
    category: 'Office Supplies',
    name: 'Kangaro HD-10D Compact Stapler',
    productCode: 'AQ-OF-001',
    barcode: '8901425007010',
    brand: 'Kangaro',
    unit: 'Piece',
    purchasePrice: 75,
    sellingPrice: 110,
    stockQuantity: 0,
    minStockAlert: 10,
    description: 'All-metal construction office stapler for No. 10 pins',
  },
  {
    category: 'Bags and Accessories',
    name: 'Zipper Canvas Pencil & Tool Pouch',
    productCode: 'AQ-BG-001',
    barcode: '8901425008017',
    brand: 'AL QASR Select',
    unit: 'Piece',
    purchasePrice: 90,
    sellingPrice: 145,
    stockQuantity: 35,
    minStockAlert: 8,
    description: 'Dual-compartment sturdy canvas pouch',
  },
  {
    category: 'Other Stationery Items',
    name: 'Camlin Whiteboard Marker Assorted (Pack of 4)',
    productCode: 'AQ-OT-001',
    barcode: '8901425009014',
    brand: 'Camlin',
    unit: 'Pack',
    purchasePrice: 82,
    sellingPrice: 120,
    stockQuantity: 40,
    minStockAlert: 10,
    description: 'Refillable dry-erase markers in Black, Blue, Red, Green',
  },
];

export async function seedDatabase(): Promise<void> {
  await runMigrations();

  await withTransaction(async (db) => {
    await db.execute(
      `INSERT IGNORE INTO roles (name, description) VALUES
       ('ADMIN', 'Shop Owner with complete access to AL QASR management system'),
       ('SALESMAN', 'Counter staff authorized for stock updates, billing, and personal history')`
    );

    const roles = await db.query<{ id: number; name: string }>('SELECT id, name FROM roles');
    const roleMap = new Map(roles.map((r) => [r.name, r.id]));

    await db.execute(
      `INSERT IGNORE INTO shop_settings (
         id, shop_name, address, receipt_footer, whatsapp_webhook_url
       ) VALUES (
         1,
         'AL QASR',
         'Main Market Road, Stationery Complex',
         'Thank you for shopping at AL QASR! Goods once sold will only be exchanged with original receipt within 7 days.',
         ''
       )`
    );

    for (const cat of DEFAULT_CATEGORIES) {
      await db.execute(
        `INSERT IGNORE INTO categories (name, description) VALUES (?, ?)`,
        [cat.name, cat.description]
      );
    }

    const adminPassword = process.env.SEED_ADMIN_PASSWORD || 'AlQasrAdmin@2026';
    const adminHash = await bcrypt.hash(adminPassword, 10);
    await db.execute(
      `INSERT IGNORE INTO users (role_id, name, username, email, phone, password_hash, is_active)
       VALUES (?, ?, ?, ?, ?, ?, 1)`,
      [roleMap.get('ADMIN'), 'AL QASR Owner', 'admin', 'owner@alqasr.local', '+91 98765 00001', adminHash]
    );

    const adminRow = await db.queryOne<{ id: number }>('SELECT id FROM users WHERE username = ?', ['admin']);
    const adminId = adminRow!.id;

    // Seed sample salesmen/suppliers/products ONLY when explicitly requested (e.g. automated tests)
    if (process.env.SEED_SAMPLE_DATA === 'true') {
      const salesmanPassword = process.env.SEED_SALESMAN_PASSWORD || 'Salesman@2026';
      const salesmanHash = await bcrypt.hash(salesmanPassword, 10);

      await db.execute(
        `INSERT IGNORE INTO users (role_id, name, username, email, phone, password_hash, is_active)
         VALUES (?, ?, ?, ?, ?, ?, 1)`,
        [roleMap.get('SALESMAN'), 'Tariq Ahmed', 'salesman1', 'tariq@alqasr.local', '+91 98765 00002', salesmanHash]
      );

      const supCount = await db.queryOne<{ cnt: number }>('SELECT COUNT(*) AS cnt FROM suppliers');
      if ((supCount?.cnt || 0) === 0) {
        await db.execute(
          `INSERT INTO suppliers (name, phone, email, address) VALUES
           ('National Paper & Stationery Mart', '+91 98111 22334', 'orders@nationalpaper.in', 'Wholesale Paper Market, Block B'),
           ('Al-Falah Distributors', '+91 98222 33445', 'sales@alfalahdist.in', 'Stationery Hub, Street 4')`
        );
      }

      const prodCount = await db.queryOne<{ cnt: number }>('SELECT COUNT(*) AS cnt FROM products');
      if ((prodCount?.cnt || 0) === 0) {
        const cats = await db.query<{ id: number; name: string }>('SELECT id, name FROM categories');
        const catMap = new Map(cats.map((c) => [c.name, c.id]));

        for (const p of STARTER_PRODUCTS) {
          const categoryId = catMap.get(p.category);
          if (!categoryId) continue;

          const prodInsert = await db.execute(
            `INSERT INTO products (
              category_id, name, product_code, barcode, brand, description, unit,
              purchase_price, selling_price, stock_quantity, min_stock_alert, created_by
            ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
            [
              categoryId,
              p.name,
              p.productCode,
              p.barcode,
              p.brand,
              p.description,
              p.unit,
              p.purchasePrice,
              p.sellingPrice,
              p.stockQuantity,
              p.minStockAlert,
              adminId,
            ]
          );
          const productId = prodInsert.insertId;

          if (p.stockQuantity > 0) {
            await db.execute(
              `INSERT INTO inventory_cost_layers (product_id, source_type, unit_cost, original_quantity, remaining_quantity)
               VALUES (?, 'INITIAL', ?, ?, ?)`,
              [productId, p.purchasePrice, p.stockQuantity, p.stockQuantity]
            );
            await db.execute(
              `INSERT INTO stock_movements (
                product_id, previous_quantity, quantity_changed, new_quantity,
                movement_type, reason, user_id, user_role
              ) VALUES (?, 0, ?, ?, 'INITIAL', 'Opening inventory setup', ?, 'ADMIN')`,
              [productId, p.stockQuantity, p.stockQuantity, adminId]
            );
          }

          if (p.stockQuantity === 0) {
            await db.execute(
              `INSERT INTO notifications (type, title, message, severity, product_id, entity_type, entity_id, target_role, created_by)
               VALUES ('OUT_OF_STOCK', ?, ?, 'CRITICAL', ?, 'PRODUCT', ?, 'ALL', ?)`,
              [
                `Out of stock: ${p.name}`,
                `${p.name} (${p.productCode}) has 0 units remaining in stock.`,
                productId,
                String(productId),
                adminId,
              ]
            );
          } else if (p.stockQuantity <= p.minStockAlert) {
            await db.execute(
              `INSERT INTO notifications (type, title, message, severity, product_id, entity_type, entity_id, target_role, created_by)
               VALUES ('LOW_STOCK', ?, ?, 'WARNING', ?, 'PRODUCT', ?, 'ALL', ?)`,
              [
                `Low stock alert: ${p.name}`,
                `${p.name} (${p.productCode}) is down to ${p.stockQuantity} ${p.unit}(s) (minimum alert: ${p.minStockAlert}).`,
                productId,
                String(productId),
                adminId,
              ]
            );
          }
        }
      }
    }
  });
}

if (process.argv[1] && process.argv[1].endsWith('seed.ts')) {
  seedDatabase()
    .then(async () => {
      console.log('TiDB seed completed successfully');
      await pool.end();
    })
    .catch(async (err) => {
      console.error('Seed failed:', err);
      await pool.end();
      process.exit(1);
    });
}
