import { parseShekelInput } from "@flow/shared";
import { z } from "zod";
import { LINE_SPLIT_DRAFT_PREFIX } from "./split-drafts";

/**
 * FLOW-325 (decision 0123). The parts editor's state and the payload it sends to
 * `save_line_split`. The cents come from the server's preview (`p_preview`), never from a
 * client copy of the rounding; this module only shapes, checks and reads the parts.
 */

/** The `get_line_split` read of one line. The split editor checks it after a write (FLOW-1375). */
export function lineSplitQueryKey(transactionId: string) {
  return ["line-split", transactionId] as const;
}

export type PartUnit = "percent" | "amount";

/** One part as the editor holds it. `value` is what the owner typed. */
export type PartDraft = {
  key: string;
  categoryId: string;
  /** null keeps the line's project (פרויקט השורה). */
  projectId: string | null;
  unit: PartUnit;
  value: string;
  /**
   * FLOW-946 (decision 0206): a gross-up part, a real item that nets against the line (gross loan
   * proceeds minus a closing cost, a credit on a payment). Its amount is subtracted from what is
   * left to allocate. Exact amount, own project; FLOW-947 (0207): either category kind.
   */
  grossUp?: boolean;
  /**
   * FLOW-947 (decision 0207): the gross-up effect, derived server-side from the category kind vs
   * the line. Optional, for explicitness; the editor leaves it unset and lets the server derive.
   */
  effect?: "contra" | "normal";
  /** FLOW-1360: the part's own note, as typed (sent trimmed; empty is none). */
  memo?: string;
};

/** The rest row. null keeps the line's own category or project. */
export type RestDraft = { categoryId: string | null; projectId: string | null };

export type PayloadPart =
  | { category_id: string; project_id: string | null; amount_minor: number; gross_up?: true; effect?: "contra" | "normal"; memo?: string }
  | { category_id: string; project_id: string | null; percent: number; memo?: string }
  | { rest: true; category_id?: string; project_id?: string | null };

/** A part `get_line_split` returns. A preview part is `PreviewPart`. */
export type ServerPart = {
  category_id: string;
  category_name?: string | null;
  project_id: string | null;
  project_name?: string | null;
  amount_minor: bigint;
  /** null for an amount, the rest, or a part restored by undo. */
  percent: number | null;
  rest: boolean;
  /** FLOW-946: a gross-up part (a real item that nets against the line). Older samples omit it. */
  grossUp?: boolean;
  /** FLOW-947 (0207): the server's derived effect on a gross-up part; null otherwise. */
  effect?: "contra" | "normal" | null;
  /** FLOW-1360: the part's memo, or null. Older samples omit it. */
  memo?: string | null;
};

export type LineSplitRead = {
  currency: string;
  lineMinor: bigint;
  parts: ServerPart[];
  /** False when a bank re-sync changed the line so the parts no longer sum to it. */
  partsMatch: boolean;
};

const minorSchema = z.union([z.number().int(), z.string().regex(/^-?\d+$/)]).transform((value) => BigInt(value));

const serverPartSchema = z.object({
  category_id: z.string(),
  category_name: z.string().nullable().optional(),
  project_id: z.string().nullable().optional().transform((value) => value ?? null),
  project_name: z.string().nullable().optional(),
  amount_minor: minorSchema,
  // A part restored by undo carries neither marker.
  percent: z.union([z.number(), z.string()]).nullable().optional().transform((value) => (value == null ? null : Number(value))),
  rest: z.boolean().nullable().optional().transform((value) => value === true),
  gross_up: z.boolean().nullable().optional().transform((value) => value === true),
  // FLOW-947 (0207): the server's derived effect on a gross-up part, for readers that surface it.
  effect: z.enum(["contra", "normal"]).nullable().optional().transform((value) => value ?? null),
  memo: z.string().nullable().optional().transform((value) => value ?? null),
}).transform((part) => ({ ...part, grossUp: part.gross_up }));

const readSchema = z.object({
  currency: z.string().optional(),
  line_minor: minorSchema,
  parts: z.array(serverPartSchema),
  parts_match: z.boolean().optional(),
});

/** `get_line_split`. null when the line is not readable (removed, another company). */
/**
 * An open review on the line holds the split, except the two the split itself answers: a split that
 * no longer adds up (split_mismatch) and a shared expense, whose אישור in לאישור opens the split
 * (unallocated_shared; save_line_split takes it and closes it, 20261026110000_shared_line_split.sql).
 */
export function splitHeldByReview(status: string | null | undefined, reason: string | null | undefined): boolean {
  return status === "open" && reason !== "split_mismatch" && reason !== "unallocated_shared";
}

export function parseLineSplit(data: unknown): LineSplitRead | null {
  if (data == null) return null;
  const parsed = readSchema.parse(data);
  return {
    currency: parsed.currency ?? "ILS",
    lineMinor: parsed.line_minor,
    parts: parsed.parts,
    partsMatch: parsed.parts_match !== false,
  };
}

/** A part of a preview answer: its amount in cents, and rest on the rest part only (FLOW-1368). */
export type PreviewPart = { amount_minor: bigint; rest: boolean };

const previewPartSchema = z.object({
  amount_minor: minorSchema,
  rest: z.boolean().nullable().optional().transform((value) => value === true),
});

/** `save_line_split(..., p_preview => true)`: the cents a save would store, in the request's order. */
export function parsePreview(data: unknown): PreviewPart[] {
  return z.array(previewPartSchema).parse(data ?? []);
}

/** 0.01–100 with at most two decimals, else null. The field already drops a third decimal. */
export function percentOf(raw: string): number | null {
  const text = raw.trim();
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(text)) return null;
  const value = Number(text);
  if (!(value > 0) || value > 100) return null;
  return value;
}

/** Whole minor units above zero, else null. */
export function amountOf(raw: string): bigint | null {
  const text = raw.trim();
  if (text === "" || text === ".") return null;
  try {
    const minor = parseShekelInput(text);
    return minor > 0n ? minor : null;
  } catch {
    return null;
  }
}

/** Minor units to what the amount field holds: "1440", "1440.5" → "1440.50". */
export function amountText(minor: bigint): string {
  const abs = minor < 0n ? -minor : minor;
  const whole = abs / 100n;
  const cents = abs % 100n;
  return cents === 0n ? String(whole) : `${String(whole)}.${String(cents).padStart(2, "0")}`;
}

/** A percent for display: up to 2 decimals, no trailing zeros. */
export function percentText(value: number): string {
  const rounded = Math.round(value * 100) / 100;
  return String(rounded);
}

/** What share of the line an amount is, for the hint under an amount field. */
export function shareOfLine(minor: bigint, lineMinor: bigint): number {
  if (lineMinor === 0n) return 0;
  return Number((minor * 1_000_000n) / lineMinor) / 10_000;
}

export type LineContext = {
  lineMinor: bigint;
  lineCategoryId: string | null;
  lineProjectId: string | null;
  /** True for a category of the other kind than the line (a reversal), except the line's own. */
  isReversal: (categoryId: string) => boolean;
  /** True for a category kept out of the P&L. Missing: every category counts. */
  keptOut?: (categoryId: string) => boolean;
  /** The owner put the line in the P&L (`in_pnl_override` true), so its kept-out parts count too. */
  lineInPnl?: boolean;
};

/**
 * A reversal part needs its own project, except in a kept-out category on a line that is not
 * forced into the P&L: that part counts in no P&L, so the server lets it go without (0138).
 */
export function reversalNeedsProject(categoryId: string, ctx: LineContext): boolean {
  if (categoryId === ctx.lineCategoryId || !ctx.isReversal(categoryId)) return false;
  return ctx.lineInPnl === true || ctx.keptOut?.(categoryId) !== true;
}

/** FLOW-1360: a part's memo for the request, trimmed; nothing when it is empty. */
function memoOf(part: PartDraft): { memo?: string } {
  const memo = part.memo?.trim() ?? "";
  return memo === "" ? {} : { memo: memo.slice(0, PART_MEMO_MAX) };
}

/** The longest memo a part takes (save_line_split, FLOW-1360). */
export const PART_MEMO_MAX = 200;

/** The request, in the order shown: the parts, then the rest. */
export function buildPayload(parts: readonly PartDraft[], rest: RestDraft): PayloadPart[] | null {
  const out: PayloadPart[] = [];
  for (const part of parts) {
    if (part.categoryId === "") return null;
    if (part.unit === "percent") {
      const percent = percentOf(part.value);
      if (percent == null) return null;
      out.push({ category_id: part.categoryId, project_id: part.projectId, percent, ...memoOf(part) });
    } else {
      const minor = amountOf(part.value);
      if (minor == null) return null;
      out.push({
        category_id: part.categoryId,
        project_id: part.projectId,
        amount_minor: Number(minor),
        ...(part.grossUp ? { gross_up: true as const } : {}),
        ...(part.grossUp && part.effect ? { effect: part.effect } : {}),
        ...memoOf(part),
      });
    }
  }
  const restPart: PayloadPart = { rest: true };
  if (rest.categoryId != null) restPart.category_id = rest.categoryId;
  if (rest.projectId != null) restPart.project_id = rest.projectId;
  out.push(restPart);
  return out;
}

/** A client check that the server would also make, or one it cannot make (an empty field). */
export type LocalIssue =
  | "incomplete"
  | "percent over"
  | "too few parts"
  | "a reversal part needs a project"
  | "a gross-up part needs a project"
  | "parts exceed the line";

export type LocalCheck = {
  /** The first issue for the footer, or null. */
  form: LocalIssue | null;
  /** Issues per part key. */
  parts: Record<string, LocalIssue>;
  /** How far the parts go over the line, in minor units (0 when they don't). */
  overMinor: bigint;
  /**
   * What the rest takes once every value is filled in: the line less the amounts and the
   * percents' rounded total (0123). Exact for the rest; the cents per percent part still come
   * from the preview. null while a value is missing.
   */
  restMinor: bigint | null;
};

export function checkParts(parts: readonly PartDraft[], rest: RestDraft, ctx: LineContext): LocalCheck {
  const issues: Record<string, LocalIssue> = {};
  let form: LocalIssue | null = null;
  let amountTotal = 0n;
  let percentHundredths = 0n;
  const note = (key: string, issue: LocalIssue) => {
    issues[key] ??= issue;
    form ??= issue;
  };
  if (parts.length === 0) form = "too few parts";
  for (const part of parts) {
    // FLOW-1360: parts may repeat a category and project; each is its own entry.
    if (part.categoryId !== "") {
      if (part.grossUp) {
        // FLOW-947 (0207): a gross-up part may carry either kind (contra on the line's own side,
        // normal on the other); it just needs its own project.
        if (part.projectId == null) note(part.key, "a gross-up part needs a project");
      } else if (part.projectId == null && reversalNeedsProject(part.categoryId, ctx)) {
        note(part.key, "a reversal part needs a project");
      }
    }
    if (part.unit === "percent") {
      const raw = part.value.trim();
      const value = Number(raw);
      if (raw !== "" && Number.isFinite(value) && value > 100) note(part.key, "percent over");
      const percent = percentOf(part.value);
      if (percent == null) note(part.key, "incomplete");
      else percentHundredths += BigInt(Math.round(percent * 100));
    } else {
      const minor = amountOf(part.value);
      if (minor == null) note(part.key, "incomplete");
      // A gross-up amount nets against the line, so it is subtracted from what is allocated.
      else amountTotal += part.grossUp ? -minor : minor;
    }
    if (part.categoryId === "") note(part.key, "incomplete");
  }
  // The percents' rounded total is round(line × Σ% / 100), the whole line at 100% (0123).
  // Only the total is computed here, to say how far the parts go over; the cents per part
  // always come from the server's preview.
  const percentMinor = percentHundredths === 10_000n
    ? ctx.lineMinor
    : (ctx.lineMinor * percentHundredths * 2n + 10_000n) / 20_000n;
  const used = amountTotal + percentMinor;
  const overMinor = used > ctx.lineMinor ? used - ctx.lineMinor : 0n;
  if (overMinor > 0n) form = "parts exceed the line";
  const complete = parts.every((part) => part.categoryId !== "" && (part.unit === "percent" ? percentOf(part.value) != null : amountOf(part.value) != null));
  return { form, parts: issues, overMinor, restMinor: complete ? ctx.lineMinor - used : null };
}

let keySeed = 0;
/**
 * A stable key for a new part row. Random, so a draft restored from sessionStorage after a
 * reload (whose rows already hold keys) never meets a repeat.
 */
/**
 * The two parts of a split made from nothing (חלוקה שווה on an empty split): the first on
 * `otherProjectId` (a project other than the line's, or null), the last takes the cents.
 */
export function equalSplitParts(lineMinor: bigint, categoryId: string, otherProjectId: string | null): PartDraft[] {
  const first = lineMinor / 2n;
  return [
    { key: newPartKey(), categoryId, projectId: otherProjectId, unit: "amount", value: amountText(first) },
    { key: newPartKey(), categoryId, projectId: null, unit: "amount", value: amountText(lineMinor - first) },
  ];
}

export function newPartKey(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return `part-${crypto.randomUUID()}`;
  keySeed += 1;
  return `part-${String(Date.now())}-${String(keySeed)}-${Math.random().toString(36).slice(2)}`;
}

/** A percent the field can hold as is: at most two decimals (the server keeps four). */
function twoDecimals(value: number): boolean {
  return Math.round(value * 100) / 100 === value;
}

/** The cents a percent takes of the line, rounded half up: the fallback when there is no preview. */
export function percentMinorOf(percent: number, lineMinor: bigint): bigint {
  const hundredths = BigInt(Math.round(percent * 100));
  if (hundredths === 10_000n) return lineMinor;
  return (lineMinor * hundredths * 2n + 10_000n) / 20_000n;
}

/**
 * Turns a saved split back into editor rows (plan §3). A part saved by percent reopens in %,
 * an amount in ₪. A percent with more than two decimals (the server keeps four) reopens in ₪
 * with its saved cents, so an untouched part is never re-sent rounded. The part marked rest becomes the rest row; a split restored by undo has no
 * marker, so the part on the line's own category with no project becomes the rest.
 */
export function draftFromRead(
  read: LineSplitRead | null | undefined,
  lineCategoryId: string | null,
): { parts: PartDraft[]; rest: RestDraft } {
  const empty = { parts: [] as PartDraft[], rest: { categoryId: null, projectId: null } as RestDraft };
  if (!read || read.parts.length === 0) return empty;
  let restIndex = read.parts.findIndex((part) => part.rest);
  if (restIndex < 0) restIndex = read.parts.findIndex((part) => part.category_id === lineCategoryId && part.project_id == null);
  const restPart = restIndex >= 0 ? read.parts[restIndex] : undefined;
  const rest: RestDraft = restPart
    ? { categoryId: restPart.category_id === lineCategoryId ? null : restPart.category_id, projectId: restPart.project_id }
    : { categoryId: null, projectId: null };
  const parts = read.parts.flatMap((part, index): PartDraft[] => {
    if (index === restIndex) return [];
    const byPercent = part.percent != null && twoDecimals(part.percent);
    return [{
      key: `saved-${String(index)}`,
      categoryId: part.category_id,
      projectId: part.project_id,
      unit: byPercent ? "percent" : "amount",
      value: byPercent && part.percent != null ? percentText(part.percent) : amountText(part.amount_minor),
      grossUp: part.grossUp,
      ...(part.memo != null ? { memo: part.memo } : {}),
    }];
  });
  return { parts, rest };
}

/** The saved split as amounts, for undo: the app has no undo RPC for a line split. */
export function amountsPayload(read: LineSplitRead | null | undefined): PayloadPart[] {
  if (!read) return [];
  return read.parts.map((part) => ({
    category_id: part.category_id,
    project_id: part.project_id,
    amount_minor: Number(part.amount_minor),
    ...(part.grossUp ? { gross_up: true as const } : {}),
    ...(part.memo != null ? { memo: part.memo } : {}),
  }));
}

export type Resolved = {
  /** Cents per part key, from the preview. */
  parts: Record<string, bigint>;
  /** What the rest takes; 0 when the server dropped it. */
  rest: bigint;
};

/**
 * Matches a preview to the rows. The preview keeps the request's order (the parts, then the rest)
 * and drops only a rest with nothing left, so the parts match by position; parts may repeat a
 * category and project (FLOW-1360). The rest is found by its marker.
 */
export function resolvePreview(preview: readonly PreviewPart[], parts: readonly PartDraft[]): Resolved {
  const out: Record<string, bigint> = {};
  const rows = preview.filter((row) => !row.rest);
  parts.forEach((part, index) => {
    const hit = rows[index];
    if (hit) out[part.key] = hit.amount_minor;
  });
  const rest = preview.find((row) => row.rest)?.amount_minor ?? 0n;
  return { parts: out, rest };
}

/** The editor's draft in sessionStorage, so a reload or a pop keeps what was typed (plan §7). */

export function lineSplitDraftKey(id: string): string {
  return `${LINE_SPLIT_DRAFT_PREFIX}${id}`;
}

export function readLineDraft(id: string): { parts: PartDraft[]; rest: RestDraft } | null {
  try {
    if (id === "" || typeof sessionStorage === "undefined") return null;
    const raw = sessionStorage.getItem(lineSplitDraftKey(id));
    if (!raw) return null;
    const parsed = z.object({
      parts: z.array(z.object({
        key: z.string(),
        categoryId: z.string(),
        projectId: z.string().nullable(),
        unit: z.enum(["percent", "amount"]),
        value: z.string(),
        grossUp: z.boolean().optional(),
        memo: z.string().optional(),
      })),
      rest: z.object({ categoryId: z.string().nullable(), projectId: z.string().nullable() }),
    }).safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export function writeLineDraft(id: string, draft: { parts: PartDraft[]; rest: RestDraft }): void {
  try {
    if (id === "" || typeof sessionStorage === "undefined") return;
    sessionStorage.setItem(lineSplitDraftKey(id), JSON.stringify(draft));
  } catch {
    // Storage blocked: the draft lives only on screen.
  }
}

export function clearLineDraft(id: string): void {
  try {
    if (typeof sessionStorage === "undefined") return;
    sessionStorage.removeItem(lineSplitDraftKey(id));
  } catch {
    // Nothing to clear.
  }
}
