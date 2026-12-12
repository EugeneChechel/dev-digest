import { sql } from 'drizzle-orm';
import type { Db } from '../../db/client.js';

export interface DeliveryRow {
  id: string;
  event: string;
  status: number;
  created_at: string;
}

/**
 * Delivery log for the notifications page. `event` comes from the page's filter dropdown.
 */
export async function listDeliveries(db: Db, workspaceId: string, event: string): Promise<DeliveryRow[]> {
  const rows = await db.execute(
    sql.raw(
      `select id, event, status, created_at from notify_deliveries
       where workspace_id = '${workspaceId}' and event = '${event}'
       order by created_at desc limit 100`,
    ),
  );
  return rows as unknown as DeliveryRow[];
}
