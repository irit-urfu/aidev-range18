export interface SplitExpenseInput {
  readonly amountKop: bigint;
  readonly payerId: string;
  readonly rosterMemberIds: readonly string[];
  readonly memberIds: readonly string[];
}

export interface ExpenseShare {
  memberId: string;
  shareKop: bigint;
}

export type ExpenseSplitErrorCode =
  | "INVALID_AMOUNT"
  | "EMPTY_SPLIT"
  | "INVALID_ROSTER"
  | "INVALID_PAYER"
  | "INVALID_MEMBER";

export class ExpenseSplitError extends Error {
  readonly code: ExpenseSplitErrorCode;

  constructor(code: ExpenseSplitErrorCode) {
    super(code);
    this.name = "ExpenseSplitError";
    this.code = code;
  }
}

export function splitExpense(_input: SplitExpenseInput): ExpenseShare[] {
  throw new Error("splitExpense is not implemented");
}
