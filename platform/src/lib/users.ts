import { store } from "./store";

export interface UserRecord {
  orcid: string;
  name: string;
  firstSeen: string;
  lastSeen: string;
}

export async function rememberUser(orcid: string, name: string) {
  const key = `userinfo:${orcid}`;
  const prev = await store().get<UserRecord>(key);
  const now = new Date().toISOString();
  await store().set(key, { orcid, name, firstSeen: prev?.firstSeen ?? now, lastSeen: now } satisfies UserRecord);
}

export async function userName(orcid: string): Promise<string | null> {
  return (await store().get<UserRecord>(`userinfo:${orcid}`))?.name ?? null;
}
