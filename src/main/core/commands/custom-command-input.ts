import { customCommandEdit, validateCustomCommandInput } from '../../../shared/custom-command-input';
import { captureOperationIssue, OperationIssueError } from '../../../shared/operation-issue';
import { CustomCommandInputError } from './custom-commands';
import { SettingsCommandError } from '../settings/settings-commands';

/** Local editor saves use issues; public CRUD and real failures retain their existing errors. */
export function customCommandInputOperation<T>(request: unknown, operation: () => T | Promise<T>) {
  return captureOperationIssue(async () => {
    if (!customCommandEdit(request)) return operation();
    validateCustomCommandInput(request);
    try {
      return await operation();
    } catch (error) {
      if (error instanceof CustomCommandInputError) throw new OperationIssueError(error.issue);
      if (error instanceof SettingsCommandError && error.code === 'REVISION_CONFLICT')
        throw new OperationIssueError({ kind: 'conflict', message: error.message });
      throw error;
    }
  });
}
