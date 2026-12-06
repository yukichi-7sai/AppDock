/** Expected, recoverable rejection. Only explicitly classified failures use this channel. */
export interface OperationIssue {
  kind: 'validation' | 'conflict';
  message: string;
  field?: string;
}

export class OperationIssueError extends Error {
  constructor(readonly issue: OperationIssue) {
    super(issue.message);
    this.name = 'OperationIssueError';
  }
}

export type OperationIssueResponse = { operationIssue: OperationIssue };

/** Electron does not preserve custom properties on rejected Error objects. */
export async function captureOperationIssue<T>(
  action: () => Promise<T>,
): Promise<T | OperationIssueResponse> {
  try {
    return await action();
  } catch (reason) {
    if (reason instanceof OperationIssueError) return { operationIssue: reason.issue };
    throw reason;
  }
}

export function throwOperationIssue(result: void | OperationIssueResponse) {
  if (result) throw new OperationIssueError(result.operationIssue);
}
