export const STANDARD_CLASS_CATALOG: Array<{ name: string; gradeLevel: number; displayOrder: number }> = [
  { name: 'LKG', gradeLevel: -1, displayOrder: 1 },
  { name: 'UKG', gradeLevel: 0, displayOrder: 2 },
  { name: 'Class 1', gradeLevel: 1, displayOrder: 3 },
  { name: 'Class 2', gradeLevel: 2, displayOrder: 4 },
  { name: 'Class 3', gradeLevel: 3, displayOrder: 5 },
  { name: 'Class 4', gradeLevel: 4, displayOrder: 6 },
  { name: 'Class 5', gradeLevel: 5, displayOrder: 7 },
  { name: 'Class 6', gradeLevel: 6, displayOrder: 8 },
  { name: 'Class 7', gradeLevel: 7, displayOrder: 9 },
  { name: 'Class 8', gradeLevel: 8, displayOrder: 10 },
  { name: 'Class 9', gradeLevel: 9, displayOrder: 11 },
  { name: 'Class 10', gradeLevel: 10, displayOrder: 12 },
  { name: 'Class 11', gradeLevel: 11, displayOrder: 13 },
  { name: 'Class 12', gradeLevel: 12, displayOrder: 14 },
];

const ROMAN_TO_NUM: Record<string, number> = {
  i: 1,
  ii: 2,
  iii: 3,
  iv: 4,
  v: 5,
  vi: 6,
  vii: 7,
  viii: 8,
  ix: 9,
  x: 10,
  xi: 11,
  xii: 12,
};

/**
 * Normalizes synonymous class names (e.g. "Grade 5", "Class 5", "Std V") so duplicates are prevented
 * and grade levels resolve deterministically across class-level authorization checks.
 */
export function normalizeClassKey(name: string): string {
  const cleaned = name
    .trim()
    .toLowerCase()
    .replace(/\./g, '')
    .replace(/[-_]+/g, ' ')
    .replace(/\s+/g, ' ');

  if (cleaned === 'lkg' || cleaned === 'lower kg' || cleaned === 'lower kindergarten') {
    return 'lkg';
  }
  if (cleaned === 'ukg' || cleaned === 'upper kg' || cleaned === 'upper kindergarten' || cleaned === 'kg') {
    return 'ukg';
  }
  if (cleaned === 'nursery' || cleaned === 'pre kg' || cleaned === 'prekg') {
    return 'nursery';
  }

  const numMatch = cleaned.match(/^(?:class|grade|std|standard)?\s*(\d{1,2})$/i);
  if (numMatch) {
    const num = Number(numMatch[1]);
    if (num >= 1 && num <= 12) {
      return `class ${num}`;
    }
  }

  const romanMatch = cleaned.match(/^(?:class|grade|std|standard)\s+([ivx]+)$/i);
  if (romanMatch && ROMAN_TO_NUM[romanMatch[1]]) {
    return `class ${ROMAN_TO_NUM[romanMatch[1]]}`;
  }

  return cleaned;
}

export function parseClassGradeLevel(name: string, displayOrder?: number | null): number | null {
  const key = normalizeClassKey(name);
  if (key === 'nursery') return -2;
  if (key === 'lkg') return -1;
  if (key === 'ukg') return 0;

  const match = key.match(/^class (\d{1,2})$/);
  if (match) {
    return Number(match[1]);
  }

  if (typeof displayOrder === 'number' && displayOrder >= 1 && displayOrder <= 14) {
    return displayOrder - 2;
  }

  return null;
}

export function inferClassDisplayOrder(name: string): number {
  const level = parseClassGradeLevel(name);
  if (level !== null) {
    if (level === -2) return 0;
    return level + 2;
  }
  return 50;
}

export function isVicePrincipalAllowedClass(classInfo: { name: string; displayOrder?: number | null }): boolean {
  const level = parseClassGradeLevel(classInfo.name, classInfo.displayOrder);
  if (level === null) {
    return false;
  }
  return level <= 8;
}

export function isSecretaryAllowedClass(classInfo: { name: string; displayOrder?: number | null }): boolean {
  const level = parseClassGradeLevel(classInfo.name, classInfo.displayOrder);
  if (level === null) {
    return true;
  }
  return level <= 10;
}
