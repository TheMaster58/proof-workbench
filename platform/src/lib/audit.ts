/** Internal audit log of owner and admin actions (who changed members or visibility, and when). */
import { store } from "./store";

export interface AuditEntry {
  at: string;
  actor: string; // ORCID iD, or "ci:<repo>" for uploads
  action: string;
  repo?: string;
  detail?: string;
}

const KEY = "audit";
const KEEP = 5000;

export async function audit(e: Omit<AuditEntry, "at">) {
  await store().lpush(KEY, { at: new Date().toISOString(), ...e });
  await store().ltrim(KEY, 0, KEEP - 1);
}

export async function recentAudit(n = 200): Promise<AuditEntry[]> {
  return store().lrange<AuditEntry>(KEY, 0, n - 1);
}
