import "server-only";
import { randomUUID } from "node:crypto";
import { dbTransaction, dbTxAll, dbTxRun } from "@/lib/db";

export function newContactTestMarker() {
  return `[SKM-TECH-CHECK:${randomUUID()}]`;
}

/** Registry membership AND the exact stored marker are required. No keyword matching. */
export async function removeRegisteredContactTests() {
  return dbTransaction(async tx => {
    const removed = await dbTxAll<{ id: number }>(tx, `DELETE FROM contact_requests
      WHERE EXISTS (SELECT 1 FROM contact_request_tests t
        WHERE t.contact_id=contact_requests.id AND substr(contact_requests.comment,1,length(t.marker))=t.marker)
      RETURNING id`);
    // SQLite FK enforcement may differ between local clients. This also keeps local parity.
    await dbTxRun(tx, "DELETE FROM contact_request_tests WHERE NOT EXISTS (SELECT 1 FROM contact_requests r WHERE r.id=contact_id)");
    return removed.length;
  });
}
