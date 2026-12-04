// MCP tool: a project's "לא רלוונטי" marks (FLOW-1422, decision 0280). One write, set_project_not_relevant, through
// mcp_set_project_not_relevant with the idempotency key, the write rate limit and undo (kind project_not_relevant, id:
// the write's id). get_project answers the marks as not_relevant. Split out of tools_specs.ts and tools_schemas.ts to
// keep them under the file-size limit.
import { z } from "zod";
import { envelopeOf, fail, type ToolResult, type ToolRpc, UUID, WRITE_REFUSED } from "./tools_args.ts";

const notRelevantSchema = z.object({
  idempotency_key: z.string().min(1).max(128),
  project_id: z.string().regex(UUID).transform((id) => id.toLowerCase()),
  kind: z.enum(["arv", "budget"]),
  marked: z.boolean(),
}).strict();

/** The tool's argument allow-list, merged into ALLOWED in tools_schemas.ts. */
export const NOT_RELEVANT_ALLOWED: Record<string, Set<string>> = {
  set_project_not_relevant: new Set(["idempotency_key", "project_id", "kind", "marked"]),
};

export const NOT_RELEVANT_WRITES = ["set_project_not_relevant"] as const;
export const NOT_RELEVANT_UNDO_KINDS = ["project_not_relevant"] as const;

function spec(name: string, description: string, properties: Record<string, unknown>) {
  return {
    name,
    description,
    inputSchema: { type: "object", properties, additionalProperties: false },
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true },
  };
}

export const NOT_RELEVANT_WRITE_SPECS = [
  spec("set_project_not_relevant", "Mark one of a project's attention items \"not relevant\" (לא רלוונטי), or clear the mark with marked false (FLOW-1422; owner or editor). kind arv: a renovation's ARV the user will not set; the investment page then drops its missing-ARV and ARV-is-an-estimate items. kind budget: a project that needs no budget; the project page then drops its no-budget card. No figure changes. Every member and device sees the mark; get_project lists the marked kinds in not_relevant. Never mark without the user's word. Refused: project not found (another company's, or an unknown id). Returns project_id, kind, marked, prior (whether it was marked before), not_relevant (the marked kinds after), undo_kind project_not_relevant and id (the write's id); undo is kind project_not_relevant with that id and puts the mark before back, a conflict once that kind was changed again.", {
    idempotency_key: { type: "string" },
    project_id: { type: "string" },
    kind: { type: "string", enum: ["arv", "budget"] },
    marked: { type: "boolean" },
  }),
];

export async function notRelevantWrite(args: Record<string, unknown>, rpc: ToolRpc): Promise<ToolResult> {
  const parsed = notRelevantSchema.safeParse(args);
  if (!parsed.success) return fail("validation", "validation");
  const result = await rpc("mcp_set_project_not_relevant", {
    p_idempotency_key: parsed.data.idempotency_key,
    p_project_id: parsed.data.project_id,
    p_kind: parsed.data.kind,
    p_marked: parsed.data.marked,
  });
  if (result.status >= 400) return fail("refused", WRITE_REFUSED);
  return envelopeOf(result.json);
}
