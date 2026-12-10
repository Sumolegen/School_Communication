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

export function buildClassSectionSearchTokens(
  className?: string | null,
  sectionName?: string | null,
): string[] {
  const cls = (className ?? '').trim();
  const sec = (sectionName ?? '').trim();
  const tokens: string[] = [];
  if (cls) tokens.push(cls);
  if (sec) tokens.push(sec);
  if (cls && sec) {
    tokens.push(`${cls} ${sec}`, `${cls}-${sec}`, `${cls} - ${sec}`);
  }
  return tokens;
}

/**
 * Splits queries like "LKG A", "LKG-A", or "Class 5 - A" into [classPart, sectionPart] pairs
 * so Prisma queries can match across separate class and section columns.
 */
export function parseClassSectionSplit(query: string): Array<{ classQuery: string; sectionQuery: string }> {
  const cleaned = query.trim().replace(/\s*-\s*/g, ' ').replace(/\s+/g, ' ');
  const parts = cleaned.split(' ').filter(Boolean);
  if (parts.length < 2) return [];
  const splits: Array<{ classQuery: string; sectionQuery: string }> = [];
  for (let i = 1; i < parts.length; i += 1) {
    splits.push({
      classQuery: parts.slice(0, i).join(' '),
      sectionQuery: parts.slice(i).join(' '),
    });
  }
  return splits;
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
