// MCP tool: a loan's flagged payments confirmed as correct (FLOW-1423), the app's הפרטים נכונים. One write,
// confirm_loan_review, through mcp_confirm_loan_split_review with the idempotency key, the write rate limit and undo
// (kind loan_review, id: the write's id). Split out of tools_specs.ts and tools_schemas.ts to keep them under the
// file-size limit.
import { z } from "zod";
import { envelopeOf, fail, type ToolResult, type ToolRpc, UUID, WRITE_REFUSED } from "./tools_args.ts";

const loanReviewSchema = z.object({
  idempotency_key: z.string().min(1).max(128),
  loan_id: z.string().regex(UUID).transform((id) => id.toLowerCase()),
}).strict();

/** The tool's argument allow-list, merged into ALLOWED in tools_schemas.ts. */
export const LOAN_REVIEW_ALLOWED: Record<string, Set<string>> = {
  confirm_loan_review: new Set(["idempotency_key", "loan_id"]),
};

export const LOAN_REVIEW_WRITES = ["confirm_loan_review"] as const;
export const LOAN_REVIEW_UNDO_KINDS = ["loan_review"] as const;

const LOAN_REVIEW_PROPERTIES: Record<string, unknown> = { idempotency_key: { type: "string" }, loan_id: { type: "string" } };

export const LOAN_REVIEW_WRITE_SPECS = [
  {
    name: "confirm_loan_review",
    description: "Confirm a loan's payments that wait for a check (list_loans flagged_parts) as correct, as the app's הפרטים נכונים does (FLOW-1423; owner or editor). A payment waits when a bank re-sync changed its line or its parts went past the loan's balance; the confirm clears each one whose parts still pass the loan rules (they add up to the line, in its currency, within the balance), so its parts count in the balance, the P&L and the reports again. A payment the rules refuse keeps waiting and is counted in left: its parts need fixing (the app's עריכה, or detach_loan_payment then attach_loan_payment). Never confirm without the user's word. Refused whole while the books are closed over a waiting payment (the books are closed through YYYY-MM-DD). Another company's loan, or an unknown id, is not_found. Returns loan_id, confirmed, left, transaction_ids (the payments confirmed), undo_kind loan_review and id (the write's id; both null when nothing was confirmed); undo is kind loan_review with that id and puts those payments back to waiting, a conflict once any of them was removed, waits again, or has other parts since.",
    inputSchema: { type: "object", properties: LOAN_REVIEW_PROPERTIES, additionalProperties: false },
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true },
  },
];

export async function loanReviewWrite(args: Record<string, unknown>, rpc: ToolRpc): Promise<ToolResult> {
  const parsed = loanReviewSchema.safeParse(args);
  if (!parsed.success) return fail("validation", "validation");
  const result = await rpc("mcp_confirm_loan_split_review", {
    p_idempotency_key: parsed.data.idempotency_key,
    p_loan_id: parsed.data.loan_id,
  });
  if (result.status >= 400) return fail("refused", WRITE_REFUSED);
  return envelopeOf(result.json);
}
