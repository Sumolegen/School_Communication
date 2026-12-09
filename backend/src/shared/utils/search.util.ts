function computeSearchRank(fields: Array<string | null | undefined>, query: string): number {
  const q = query.trim().toLowerCase();
  if (!q) return 3;

  const cleaned = fields.map((f) => (f ?? '').trim().toLowerCase()).filter(Boolean);
  const primary = cleaned[0] ?? '';

  if (primary.startsWith(q)) {
    return 0;
  }

  const primaryWords = primary.split(/\s+/).slice(1);
  if (primaryWords.some((word) => word.startsWith(q)) || cleaned.slice(1).some((f) => f.startsWith(q))) {
    return 1;
  }

  return 2;
}

/**
 * Reorders items matching a search query so primary values starting with the query come first.
 */
export function sortBySearchPrefix<T>(
  items: T[],
  query: string | null | undefined,
  getFields: (item: T) => Array<string | null | undefined>,
): T[] {
  const q = query?.trim().toLowerCase();
  if (!q || items.length <= 1) {
    return items;
  }

  return items
    .map((item, idx) => {
      const fields = getFields(item);
      const primary = (fields[0] ?? '').trim().toLowerCase();
      return {
        item,
        idx,
        rank: computeSearchRank(fields, q),
        primary,
      };
    })
    .sort((a, b) => {
      if (a.rank !== b.rank) return a.rank - b.rank;
      if (a.rank === 0 && a.primary !== b.primary) {
        return a.primary.localeCompare(b.primary);
      }
      return a.idx - b.idx;
    })
    .map((entry) => entry.item);
}
