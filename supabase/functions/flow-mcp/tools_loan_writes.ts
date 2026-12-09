// MCP tools: the loan writes kept out of tools_specs.ts, tools_schemas.ts and tools_write.ts (each at its file-size
// limit): confirm_loan_review (FLOW-1423) and set_loan_payment (FLOW-1435). One list each, merged into theirs.
import { type ToolResult, type ToolRpc } from "./tools_args.ts";
import { LOAN_PAYMENT_ALLOWED, LOAN_PAYMENT_UNDO_KINDS, LOAN_PAYMENT_WRITE_SPECS, LOAN_PAYMENT_WRITES, loanPaymentWrite } from "./tools_loan_payment.ts";
import { LOAN_REVIEW_ALLOWED, LOAN_REVIEW_UNDO_KINDS, LOAN_REVIEW_WRITE_SPECS, LOAN_REVIEW_WRITES, loanReviewWrite } from "./tools_loan_review.ts";

export const LOAN_WRITES_ALLOWED: Record<string, Set<string>> = { ...LOAN_REVIEW_ALLOWED, ...LOAN_PAYMENT_ALLOWED };
export const LOAN_WRITES = [...LOAN_REVIEW_WRITES, ...LOAN_PAYMENT_WRITES] as const;
export const LOAN_WRITES_UNDO_KINDS = [...LOAN_REVIEW_UNDO_KINDS, ...LOAN_PAYMENT_UNDO_KINDS] as const;
export const LOAN_WRITES_SPECS = [...LOAN_REVIEW_WRITE_SPECS, ...LOAN_PAYMENT_WRITE_SPECS];

export function loanWrite(name: string, args: Record<string, unknown>, rpc: ToolRpc): Promise<ToolResult> {
  return name === "set_loan_payment" ? loanPaymentWrite(args, rpc) : loanReviewWrite(args, rpc);
}
