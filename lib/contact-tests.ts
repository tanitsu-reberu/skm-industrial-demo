import "server-only";
import { randomUUID } from "node:crypto";
import { dbTransaction, dbTxAll, dbTxRun, dbTxGet, type DbTxExecutor } from "@/lib/db";

export function newContactTestMarker() {
  return `[SKM-TECH-CHECK:${randomUUID()}]`;
}

export async function registerContactTest(tx: DbTxExecutor, contactId: number, marker: string) {
  // dbTxRun appends RETURNING id for PostgreSQL inserts. This table deliberately
  // has contact_id as its primary key, so return that column explicitly.
  const row = await dbTxGet<{ contact_id: number | string }>(tx,
    "INSERT INTO contact_request_tests (contact_id,marker) VALUES (?,?) RETURNING contact_id", [contactId,marker]);
  if (!row) throw new Error("Test registration returned no contact id");
}

/** Registry membership AND the exact stored marker are required. No keyword matching. */
export async function removeRegisteredContactTests() {
  return dbTransaction(async tx => {
    const removed = await dbTxAll<{ id: number }>(tx, `DELETE FROM contact_requests
      WHERE is_test AND EXISTS (SELECT 1 FROM contact_request_tests t
        WHERE t.contact_id=contact_requests.id AND substr(contact_requests.comment,1,length(t.marker))=t.marker)
      RETURNING id`);
    // SQLite FK enforcement may differ between local clients. This also keeps local parity.
    await dbTxRun(tx, "DELETE FROM contact_request_tests WHERE NOT EXISTS (SELECT 1 FROM contact_requests r WHERE r.id=contact_id)");
    return removed.length;
  });
}
