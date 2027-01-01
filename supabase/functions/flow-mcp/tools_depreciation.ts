// MCP tools: fixed assets and their depreciation (FLOW-1385, decision 0274). create_fixed_asset,
// update_fixed_asset, dispose_fixed_asset and delete_fixed_asset write (owner or editor, idempotency
// key, undo); list_fixed_assets and get_fixed_asset read (any member). The database does the work in
// mcp_create_fixed_asset and its siblings; a daily job posts each due month as a journal entry.
import { z } from "zod";
import { envelopeOf, fail, isCalendarDate, ok, READ_REFUSED, type ToolResult, type ToolRpc, UUID, WRITE_REFUSED } from "./tools_args.ts";

export const DEPRECIATION_READS = ["list_fixed_assets", "get_fixed_asset"] as const;
export const DEPRECIATION_WRITES = ["create_fixed_asset", "update_fixed_asset", "dispose_fixed_asset", "delete_fixed_asset"] as const;

export const ASSET_CLASSES = [
  "residential_rental",
  "nonresidential_real",
  "macrs_3",
  "macrs_5",
  "macrs_7",
  "macrs_15",
  "straight_line",
] as const;

/** Merged into LEDGER_ALLOWED (tools_ledger.ts): the argument allow-list of each depreciation tool. */
export const DEPRECIATION_ALLOWED: Record<string, Set<string>> = {
  list_fixed_assets: new Set(["status", "project_id"]),
  get_fixed_asset: new Set(["asset_id", "rows"]),
  create_fixed_asset: new Set([
    "idempotency_key",
    "name",
    "asset_class",
    "placed_in_service",
    "cost_basis_minor",
    "project_id",
    "land_minor",
    "salvage_minor",
    "recovery_years",
    "expense_category_id",
    "prior_depreciation_minor",
    "prior_through",
    "currency",
    "description",
  ]),
  update_fixed_asset: new Set(["idempotency_key", "asset_id", "changes"]),
  dispose_fixed_asset: new Set(["idempotency_key", "asset_id", "disposed_on", "kind", "proceeds_minor"]),
  delete_fixed_asset: new Set(["idempotency_key", "asset_id"]),
};

const KEY = z.string().min(1).max(128);
const ID = z.string().regex(UUID).transform((id) => id.toLowerCase());
const DAY = z.string().refine(isCalendarDate);
// FLOW-870: placed in service from 1950 on (the database refuses earlier too).
const SERVICE_DAY = DAY.refine((day) => day >= "1950-01-01", "placed_in_service: from 1950-01-01");
const MINOR = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
const POSITIVE = z.number().int().positive().max(Number.MAX_SAFE_INTEGER);
const YEARS = z.number().min(1).max(50).refine((years) => Number.isInteger(years * 2), "recovery_years: whole or half years");

const createSchema = z.object({
  idempotency_key: KEY,
  name: z.string().trim().min(1).max(120),
  asset_class: z.enum(ASSET_CLASSES),
  placed_in_service: SERVICE_DAY,
  cost_basis_minor: POSITIVE,
  project_id: ID.nullish(),
  land_minor: MINOR.nullish(),
  salvage_minor: MINOR.nullish(),
  recovery_years: YEARS.nullish(),
  expense_category_id: ID.nullish(),
  prior_depreciation_minor: MINOR.nullish(),
  prior_through: DAY.nullish(),
  currency: z.string().regex(/^[A-Z]{3}$/).nullish(),
  description: z.string().trim().min(1).max(500).nullish(),
}).strict()
  .refine((b) => (b.asset_class === "straight_line") === (b.recovery_years != null), "recovery_years: for straight_line only, and required there")
  .refine((b) => ((b.prior_depreciation_minor ?? 0) > 0) === (b.prior_through != null), "prior_depreciation_minor and prior_through go together");

const changesSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  description: z.string().trim().min(1).max(500).nullable().optional(),
  project_id: ID.nullable().optional(),
  cost_basis_minor: POSITIVE.optional(),
  land_minor: MINOR.optional(),
  salvage_minor: MINOR.optional(),
  recovery_years: YEARS.optional(),
  expense_category_id: ID.optional(),
  prior_depreciation_minor: MINOR.optional(),
  prior_through: DAY.nullable().optional(),
  asset_class: z.enum(ASSET_CLASSES).optional(),
  placed_in_service: SERVICE_DAY.optional(),
}).strict().refine((c) => Object.keys(c).length > 0, "nothing to change");

const updateSchema = z.object({ idempotency_key: KEY, asset_id: ID, changes: changesSchema }).strict();
const disposeSchema = z.object({
  idempotency_key: KEY,
  asset_id: ID,
  disposed_on: DAY,
  kind: z.enum(["sold", "retired"]),
  proceeds_minor: MINOR.nullish(),
}).strict();
const deleteSchema = z.object({ idempotency_key: KEY, asset_id: ID }).strict();
const listSchema = z.object({
  status: z.enum(["active", "fully_depreciated", "disposed"]).nullish(),
  project_id: ID.nullish(),
}).strict();
const getSchema = z.object({ asset_id: ID, rows: z.enum(["all", "planned", "none"]).nullish() }).strict();

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function problem(error: z.ZodError): ToolResult {
  const issue = error.issues[0];
  const field = issue?.path.join(".");
  return fail("validation", field ? `${field}: ${issue.message}` : issue?.message ?? "validation");
}

/**
 * FLOW-1452: the fields an answer repeats. The flat disposal trio is `disposal{}` in get_fixed_asset and
 * three nulls on an asset that is not disposed; a row's kind is its state (prior, else depreciation) and its
 * month is due_date's; seq is that month counted from placed_in_service (months of 0 are left out, so it can
 * skip); with rows planned every row is planned with no entry.
 */
function withoutDisposalFields(asset: Record<string, unknown>): Record<string, unknown> {
  const { disposed_on: _on, disposal_kind: _kind, disposal_proceeds_minor: _proceeds, ...rest } = asset;
  return rest;
}

function assetAnswer(asset: Record<string, unknown>, planned: boolean): Record<string, unknown> {
  const shown = withoutDisposalFields(asset);
  if (!Array.isArray(shown.rows)) return shown;
  shown.rows = (shown.rows as Record<string, unknown>[]).map((row) => {
    const { seq: _seq, period: _period, kind: _kind, ...kept } = row;
    if (!planned) return kept;
    const { state: _state, entry_id: _entry, ...open } = kept;
    return open;
  });
  return shown;
}

export async function depreciationRead(
  name: typeof DEPRECIATION_READS[number],
  args: Record<string, unknown>,
  rpc: ToolRpc,
): Promise<ToolResult> {
  if (name === "list_fixed_assets") {
    const p = listSchema.safeParse(args);
    if (!p.success) return problem(p.error);
    const result = await rpc("mcp_list_fixed_assets", { p_status: p.data.status ?? null, p_project_id: p.data.project_id ?? null });
    if (result.status >= 400 || !isObject(result.json) || !Array.isArray(result.json.assets)) return fail("refused", READ_REFUSED);
    const assets = (result.json.assets as Record<string, unknown>[]).map((asset) =>
      asset.disposed_on == null ? withoutDisposalFields(asset) : asset
    );
    return ok({ ...result.json, assets });
  }
  const p = getSchema.safeParse(args);
  if (!p.success) return problem(p.error);
  // FLOW-1396: rows goes to the database only when given.
  const body: Record<string, unknown> = { p_asset_id: p.data.asset_id };
  if (p.data.rows != null) body.p_rows = p.data.rows;
  const result = await rpc("mcp_get_fixed_asset", body);
  if (result.status >= 400) return fail("refused", READ_REFUSED);
  if (result.json == null) return fail("not_found", "asset not found");
  if (!isObject(result.json) || (p.data.rows !== "none" && !Array.isArray(result.json.rows))) return fail("refused", READ_REFUSED);
  return ok(assetAnswer(result.json, p.data.rows === "planned"));
}

export async function depreciationWrite(
  name: typeof DEPRECIATION_WRITES[number],
  args: Record<string, unknown>,
  rpc: ToolRpc,
): Promise<ToolResult> {
  let rpcName: string;
  let body: Record<string, unknown>;
  if (name === "create_fixed_asset") {
    const p = createSchema.safeParse(args);
    if (!p.success) return problem(p.error);
    rpcName = "mcp_create_fixed_asset";
    body = {
      p_idempotency_key: p.data.idempotency_key,
      p_name: p.data.name,
      p_asset_class: p.data.asset_class,
      p_placed_in_service: p.data.placed_in_service,
      p_cost_basis_minor: p.data.cost_basis_minor,
      p_project_id: p.data.project_id ?? null,
      p_land_minor: p.data.land_minor ?? 0,
      p_salvage_minor: p.data.salvage_minor ?? 0,
      p_recovery_years: p.data.recovery_years ?? null,
      p_expense_category_id: p.data.expense_category_id ?? null,
      p_prior_depreciation_minor: p.data.prior_depreciation_minor ?? 0,
      p_prior_through: p.data.prior_through ?? null,
      p_currency: p.data.currency ?? null,
      p_description: p.data.description ?? null,
    };
  } else if (name === "update_fixed_asset") {
    const p = updateSchema.safeParse(args);
    if (!p.success) return problem(p.error);
    rpcName = "mcp_update_fixed_asset";
    body = { p_idempotency_key: p.data.idempotency_key, p_asset_id: p.data.asset_id, p_changes: p.data.changes };
  } else if (name === "dispose_fixed_asset") {
    const p = disposeSchema.safeParse(args);
    if (!p.success) return problem(p.error);
    rpcName = "mcp_dispose_fixed_asset";
    body = {
      p_idempotency_key: p.data.idempotency_key,
      p_asset_id: p.data.asset_id,
      p_disposed_on: p.data.disposed_on,
      p_kind: p.data.kind,
      p_proceeds_minor: p.data.proceeds_minor ?? null,
    };
  } else {
    const p = deleteSchema.safeParse(args);
    if (!p.success) return problem(p.error);
    rpcName = "mcp_delete_fixed_asset";
    body = { p_idempotency_key: p.data.idempotency_key, p_asset_id: p.data.asset_id };
  }
  const result = await rpc(rpcName, body);
  if (result.status >= 400) return fail("refused", WRITE_REFUSED);
  return envelopeOf(result.json);
}
