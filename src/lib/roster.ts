export interface RosterStudent {
  id?: string;
  fullName: string;
  studentId: string;
  studentIdNorm: string;
  groupNum: number;
  sheetRow?: number | null;
  telegram?: string | null;
  phone?: string | null;
  isWalkin?: boolean;
}

/**
 * Standardize student IDs cleanly for Google Sheets and Postgres:
 * uppercase "ETS" prefix, slash separator instead of backslash/dash after ETS,
 * and prepend "ETS" if an ID starts directly with digits (e.g. "0323/18" -> "ETS0323/18").
 */
export function formatCanonicalStudentId(raw: string): string {
  const cleaned = raw.trim().replace(/\s+/g, " ").replace(/\\/g, "/");
  if (!cleaned) return "";
  if (/^ets/i.test(cleaned)) {
    let rest = cleaned.slice(3).trimStart();
    if (rest.startsWith("-")) rest = rest.slice(1);
    return `ETS${rest.replace(/-/g, "/")}`;
  }
  if (/^\d/.test(cleaned)) {
    return `ETS${cleaned.replace(/-/g, "/")}`;
  }
  return cleaned;
}

/**
 * Strip everything except lowercase alphanumeric characters so variations like
 * "ETS 0056/18", "ETS-0056-18", and "ets0056/18" normalize identically.
 */
export function normalizeStudentId(raw: string): string {
  return raw.trim().toLowerCase().replace(/[^a-z0-9]/g, "");
}

/**
 * Generate candidate normalized keys so a student typing "0056/18" or "005618"
 * can also match "ETS0056/18" when unambiguous.
 */
export function buildLookupCandidates(raw: string): string[] {
  const norm = normalizeStudentId(raw);
  if (!norm) return [];
  const keys = new Set<string>([norm]);

  if (norm.startsWith("eets")) {
    keys.add(norm.slice(4));
    keys.add("ets" + norm.slice(4));
  } else if (norm.startsWith("ets")) {
    keys.add(norm.slice(3));
    keys.add("eets" + norm.slice(3));
  } else if (/^\d{4,6}$/.test(norm)) {
    keys.add("ets" + norm);
    keys.add("eets" + norm);
  }
  return Array.from(keys);
}

/**
 * Match a raw student ID input against any list of roster records.
 * Returns { match, ambiguous }: if exact normalized match exists, prefers exact;
 * otherwise matches stripped-prefix candidates only if unique.
 */
export function findStudentByIdInput<
  T extends { studentIdNorm: string }
>(students: T[], rawInput: string): { match: T | null; ambiguous: boolean } {
  const norm = normalizeStudentId(rawInput);
  if (!norm) return { match: null, ambiguous: false };

  const exact = students.find((s) => s.studentIdNorm === norm);
  if (exact) return { match: exact, ambiguous: false };

  const candidates = new Set(buildLookupCandidates(rawInput));
  const fuzzyHits = students.filter((s) => {
    const sCandidates = buildLookupCandidates(s.studentIdNorm);
    return sCandidates.some((k) => candidates.has(k));
  });

  if (fuzzyHits.length === 1) return { match: fuzzyHits[0], ambiguous: false };
  if (fuzzyHits.length > 1) return { match: null, ambiguous: true };
  return { match: null, ambiguous: false };
}
