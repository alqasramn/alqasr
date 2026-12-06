import { DbClient } from '../db/pool.js';

export async function addCostLayer(
  db: DbClient,
  params: {
    productId: number;
    sourceType: 'INITIAL' | 'PURCHASE' | 'STOCK_IN' | 'RETURN' | 'ADJUSTMENT';
    sourceId?: number | null;
    unitCost: number;
    quantity: number;
  }
): Promise<void> {
  if (params.quantity <= 0) return;
  await db.execute(
    `INSERT INTO inventory_cost_layers (
      product_id, source_type, source_id, unit_cost, original_quantity, remaining_quantity
    ) VALUES (?, ?, ?, ?, ?, ?)`,
    [
      params.productId,
      params.sourceType,
      params.sourceId ?? null,
      params.unitCost,
      params.quantity,
      params.quantity,
    ]
  );
}

/**
 * Consumes `quantity` units from FIFO inventory_cost_layers for `productId`
 * and returns { totalCost, averageUnitCost }.
 */
export async function consumeCostLayersFIFO(
  db: DbClient,
  productId: number,
  quantity: number,
  fallbackUnitCost: number
): Promise<{ totalCost: number; averageUnitCost: number }> {
  if (quantity <= 0) {
    return { totalCost: 0, averageUnitCost: fallbackUnitCost };
  }

  const layers = await db.query<{
    id: number;
    unit_cost: number;
    remaining_quantity: number;
  }>(
    `SELECT id, unit_cost, remaining_quantity
     FROM inventory_cost_layers
     WHERE product_id = ? AND remaining_quantity > 0
     ORDER BY created_at ASC, id ASC
     FOR UPDATE`,
    [productId]
  );

  let remainingToConsume = quantity;
  let totalCost = 0;

  for (const layer of layers) {
    if (remainingToConsume <= 0) break;
    const take = Math.min(remainingToConsume, layer.remaining_quantity);
    totalCost += take * Number(layer.unit_cost);
    remainingToConsume -= take;

    await db.execute(
      `UPDATE inventory_cost_layers SET remaining_quantity = remaining_quantity - ? WHERE id = ?`,
      [take, layer.id]
    );
  }

  if (remainingToConsume > 0) {
    totalCost += remainingToConsume * fallbackUnitCost;
  }

  const roundedTotal = Math.round(totalCost * 100) / 100;
  const averageUnitCost = Math.round((roundedTotal / quantity) * 100) / 100;
  return { totalCost: roundedTotal, averageUnitCost };
}
