import { Router } from 'express';
import { z } from 'zod';
import { execute, query, queryOne } from '../db/pool.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { validateBody } from '../middleware/validate.js';
import { logActivity } from '../services/auditService.js';
import { AppError, asyncHandler } from '../utils/errors.js';

const router = Router();

const categorySchema = z.object({
  name: z.string().trim().min(2, 'Category name must be at least 2 characters').max(120),
  description: z.string().trim().max(500).optional().nullable(),
  isActive: z.boolean().optional(),
});

router.get(
  '/',
  requireAuth,
  asyncHandler(async (req, res) => {
    const includeInactive = req.query.includeInactive === 'true' && req.user!.role === 'ADMIN';
    const rows = await query<Record<string, unknown>>(
      `SELECT c.id, c.name, c.description, c.is_active, c.created_at, c.updated_at,
              COUNT(p.id) AS product_count
       FROM categories c
       LEFT JOIN products p ON p.category_id = c.id
       ${includeInactive ? '' : 'WHERE c.is_active = 1'}
       GROUP BY c.id
       ORDER BY c.name ASC`
    );
    res.json({
      categories: rows.map((r) => ({
        ...r,
        is_active: Boolean(r.is_active),
        product_count: Number(r.product_count || 0),
      })),
    });
  })
);

router.post(
  '/',
  requireAuth,
  requireRole('ADMIN'),
  validateBody(categorySchema),
  asyncHandler(async (req, res) => {
    const { name, description } = req.body as z.infer<typeof categorySchema>;
    const existing = await queryOne<{ id: number }>(
      'SELECT id FROM categories WHERE LOWER(name) = LOWER(?)',
      [name]
    );
    if (existing) {
      throw new AppError(409, 'A category with this name already exists');
    }

    const result = await execute(
      `INSERT INTO categories (name, description) VALUES (?, ?)`,
      [name, description || null]
    );

    const category = await queryOne<Record<string, unknown>>(
      'SELECT * FROM categories WHERE id = ?',
      [result.insertId]
    );

    await logActivity({
      userId: req.user!.id,
      username: req.user!.username,
      userRole: req.user!.role,
      actionType: 'CATEGORY_CREATED',
      description: `Created category "${name}"`,
      entityType: 'CATEGORY',
      entityId: result.insertId,
      ipAddress: req.ip,
    });

    res.status(201).json({ category: category ? { ...category, is_active: Boolean(category.is_active) } : null });
  })
);

router.patch(
  '/:id',
  requireAuth,
  requireRole('ADMIN'),
  validateBody(categorySchema.partial()),
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) throw new AppError(400, 'Invalid category ID');

    const { name, description, isActive } = req.body as Partial<z.infer<typeof categorySchema>>;
    const existing = await queryOne<{
      id: number;
      name: string;
      description: string | null;
      is_active: number | boolean;
    }>('SELECT * FROM categories WHERE id = ?', [id]);
    if (!existing) throw new AppError(404, 'Category not found');

    if (name) {
      const dup = await queryOne<{ id: number }>(
        'SELECT id FROM categories WHERE LOWER(name) = LOWER(?) AND id <> ?',
        [name, id]
      );
      if (dup) {
        throw new AppError(409, 'Another category already uses this name');
      }
    }

    const nextName = name ?? existing.name;
    const nextDesc = description !== undefined ? description || null : existing.description;
    const nextActive = isActive !== undefined ? (isActive ? 1 : 0) : existing.is_active ? 1 : 0;

    await execute(
      `UPDATE categories SET name = ?, description = ?, is_active = ?, updated_at = NOW() WHERE id = ?`,
      [nextName, nextDesc, nextActive, id]
    );

    const updated = await queryOne<Record<string, unknown>>(
      'SELECT * FROM categories WHERE id = ?',
      [id]
    );

    await logActivity({
      userId: req.user!.id,
      username: req.user!.username,
      userRole: req.user!.role,
      actionType: 'CATEGORY_UPDATED',
      description: `Updated category "${nextName}"`,
      entityType: 'CATEGORY',
      entityId: id,
      ipAddress: req.ip,
    });

    res.json({ category: updated ? { ...updated, is_active: Boolean(updated.is_active) } : null });
  })
);

router.delete(
  '/:id',
  requireAuth,
  requireRole('ADMIN'),
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) throw new AppError(400, 'Invalid category ID');

    const prodRef = await queryOne<{ cnt: number }>(
      'SELECT COUNT(*) AS cnt FROM products WHERE category_id = ?',
      [id]
    );
    if ((prodRef?.cnt || 0) > 0) {
      throw new AppError(
        409,
        'Cannot delete category because products are assigned to it. Deactivate the category instead.'
      );
    }

    const cat = await queryOne<{ name: string }>('SELECT name FROM categories WHERE id = ?', [id]);
    if (!cat) throw new AppError(404, 'Category not found');

    await execute('DELETE FROM categories WHERE id = ?', [id]);

    await logActivity({
      userId: req.user!.id,
      username: req.user!.username,
      userRole: req.user!.role,
      actionType: 'CATEGORY_DELETED',
      description: `Deleted unused category "${cat.name}"`,
      entityType: 'CATEGORY',
      entityId: id,
      ipAddress: req.ip,
    });

    res.json({ message: 'Category deleted' });
  })
);

export default router;
