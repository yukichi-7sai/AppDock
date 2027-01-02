import { AutomationError } from '../../core/automation/appdock-api';

export class AiError extends AutomationError {}
export class ImageAiError extends AutomationError {}

export function aiFail(code: string, message: string): never {
  throw new AiError(code, message);
}
