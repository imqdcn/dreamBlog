const DREAM_UID = 'api::dream.dream';
const DEFAULT_TTL_HOURS = 24;

export function resolveTtlHours(raw: string | undefined = process.env.PENDING_ENTRY_TTL_HOURS): number {
  const n = Number(raw);
  return raw !== undefined && raw !== '' && Number.isFinite(n) && n > 0 ? n : DEFAULT_TTL_HOURS;
}

/** Strapi documents filters selecting pending dreams older than the TTL. */
export function buildExpiredPendingFilters(now: Date, ttlHours: number) {
  const cutoff = new Date(now.getTime() - ttlHours * 3600 * 1000);
  return { status: 'pending', createdAt: { $lt: cutoff.toISOString() } };
}

/** Deletes expired pending entries; returns the number deleted. */
export async function cleanupPendingEntries(strapi: any, now: Date = new Date(), ttlHours = resolveTtlHours()) {
  const docs = strapi.documents(DREAM_UID);
  const expired = await docs.findMany({
    filters: buildExpiredPendingFilters(now, ttlHours),
    fields: ['documentId'],
    limit: 1000,
  });
  let deleted = 0;
  for (const d of expired ?? []) {
    try {
      await docs.delete({ documentId: d.documentId });
      deleted += 1;
    } catch (err) {
      strapi.log?.warn?.(`pending cleanup failed for ${d.documentId}: ${(err as Error).message}`);
    }
  }
  return deleted;
}

export default {
  '*/10 * * * *': async ({ strapi }: { strapi: any }) => {
    try {
      const n = await cleanupPendingEntries(strapi);
      if (n > 0) strapi.log?.info?.(`pending cleanup removed ${n} expired entries`);
    } catch (err) {
      strapi.log?.error?.(`pending cleanup error: ${(err as Error).message}`);
    }
  },
};
