import { AsyncLocalStorage } from 'node:async_hooks';
import type { OperationFeedback, OperationFeedbackResponse } from '../../../shared/operation-feedback';

/** Bind a receipt to its initiating request, including concurrent asynchronous work. */
export class OperationFeedbackReporter {
  private context = new AsyncLocalStorage<{ open: boolean; feedback?: OperationFeedback }>();
  constructor(private log: (source: string, message: string) => void) {}

  async capture<T>(run: () => T | Promise<T>): Promise<OperationFeedbackResponse<T>> {
    const context = { open: true } as { open: boolean; feedback?: OperationFeedback };
    return this.context.run(context, async () => {
      try {
        const value = await run();
        return { value, ...(context.feedback ? { feedback: context.feedback } : {}) };
      } finally {
        // Detached work cannot add a receipt to an already completed request.
        context.open = false;
      }
    });
  }

  report(source: string, title: string, message: string): void {
    try {
      this.log(source, `${title}\n${message}`);
    } catch {
      // Feedback must not change the outcome of the completed operation.
    }
    const context = this.context.getStore();
    if (context?.open && message) context.feedback = { message };
  }
}
