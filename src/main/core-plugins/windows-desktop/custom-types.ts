import { hostText } from '../../../shared/i18n';
import { inputCommandType, normalizeInputKeys } from '../../../shared/input-command';
import {
  processWindowType,
  processWindowProblem,
} from '../../../shared/core-plugins/windows-desktop';
import { processCommandType } from '../../../shared/process-launch';
import { AutomationError } from '../../core/automation/appdock-api';
import { CustomCommandError, type CustomCommandService } from '../../core/commands/custom-commands';
import type { InputInvocation } from '../../core/commands/command-contexts';
import type { ExecutionPermission } from '../../core/security/execution-permissions';
import type { NativeInput } from '../../platform/windows/input/native-input';
import {
  ProcessLaunchError,
  processLaunchSpec,
  type ProcessLaunchService,
} from '../../platform/windows/process-launch';
import type { CorePlugins } from '../core-plugins';

export function registerWindowsDesktopTypes(options: {
  plugins: CorePlugins;
  commands: CustomCommandService;
  appDirectory: string;
  launcher: ProcessLaunchService;
  input(): NativeInput | undefined;
  allowed(permission: ExecutionPermission, invocation: InputInvocation): boolean;
}) {
  const core = { id: 'windows-desktop' as const, plugins: options.plugins };
  const validateProcessConfig = (config: Record<string, unknown>) => {
    try {
      processLaunchSpec(config, options.appDirectory);
      return null;
    } catch {
      return hostText('services.index.processArguments');
    }
  };
  const validateInputConfig = (config: Record<string, unknown>) => {
    try {
      normalizeInputKeys(config.keys);
      return null;
    } catch {
      return hostText('services.index.inputKeys');
    }
  };
  options.commands.registerHost(
    () => processCommandType,
    async (config, context) => {
      try {
        return await options.launcher.start(config, context, () =>
          options.allowed('runProcesses', context),
        );
      } catch (error) {
        if (error instanceof ProcessLaunchError)
          throw new CustomCommandError(error.code, error.message);
        throw error;
      }
    },
    {
      authorized: (context) => options.allowed('runProcesses', context),
      validateConfig: validateProcessConfig,
      unavailableReason: validateProcessConfig,
      stateVersion: () => 0,
    },
    core,
  );
  options.commands.registerHost(
    () => inputCommandType,
    async (config, context) => {
      if (!options.allowed('sendInput', context))
        throw new CustomCommandError('API_DISABLED', hostText('services.index.inputPermission'));
      const nativeInput = options.input();
      if (!nativeInput)
        throw new CustomCommandError('NOT_READY', hostText('services.index.inputNotReady'));
      try {
        return await nativeInput.send(
          'input.sendKeys',
          { keys: normalizeInputKeys(config.keys) },
          'host:custom-input',
          context,
        );
      } catch (error) {
        if (error instanceof AutomationError)
          throw new CustomCommandError(error.code, error.message);
        throw error;
      }
    },
    {
      authorized: (context) => options.allowed('sendInput', context),
      validateConfig: validateInputConfig,
      unavailableReason: validateInputConfig,
      stateVersion: () => 0,
    },
    core,
  );
  options.commands.registerHost(
    () => processWindowType,
    async (config, context) => {
      if (!options.allowed('sendInput', context))
        throw new CustomCommandError('API_DISABLED', hostText('services.index.inputPermission'));
      const input = options.input();
      if (!input)
        throw new CustomCommandError('NOT_READY', hostText('services.index.inputNotReady'));
      try {
        return await input.send(
          'desktop.processWindow',
          { config },
          'host:process-window',
          context,
        );
      } catch (error) {
        if (error instanceof AutomationError)
          throw new CustomCommandError(error.code, error.message);
        throw error;
      }
    },
    {
      authorized: (context) => options.allowed('sendInput', context),
      validateConfig: processWindowProblem,
      unavailableReason: processWindowProblem,
      stateVersion: () => 0,
    },
    core,
  );
}
