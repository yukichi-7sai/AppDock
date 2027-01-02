import { hostText } from '../../../shared/i18n';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import fs from 'node:fs';
import { atomicWrite } from '../../core/settings/settings';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { HostSettings, LaunchState } from '../../../shared/contracts';

const execute = promisify(execFile);
export const windowsOperationTimeoutMs = 180_000;
export class WindowsOperationCancelled extends Error {}
// Only the Base64 alphabet reaches the PowerShell parser, in both argument and expression mode.
export const psString = (value: string) =>
  `([Text.Encoding]::Unicode.GetString([Convert]::FromBase64String('${Buffer.from(value, 'utf16le').toString('base64')}')))`;
export const encodedScript = (value: string) => Buffer.from(value, 'utf16le').toString('base64');
// Groups omits deny-only SIDs from filtered UAC tokens; user claims retain them.
export const administratorAccountExpression = `[bool]($identity.UserClaims | Where-Object {
  $_.Value -eq 'S-1-5-32-544' -and
  ($_.Type -eq [Security.Claims.ClaimTypes]::GroupSid -or $_.Type -eq [Security.Claims.ClaimTypes]::DenyOnlySid)
})`;
export const powershell = () =>
  path.win32.join(
    process.env.SystemRoot || 'C:\\Windows',
    'System32',
    'WindowsPowerShell',
    'v1.0',
    'powershell.exe',
  );
export async function runPowerShell(script: string, encode = true): Promise<string> {
  try {
    const result = await execute(
      powershell(),
      [
        '-NoLogo',
        '-NoProfile',
        '-NonInteractive',
        '-ExecutionPolicy',
        'Bypass',
        encode ? '-EncodedCommand' : '-Command',
        (encode ? encodedScript : (value: string) => value)(
          `$ProgressPreference='SilentlyContinue'\n[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)\ntry { ${script}\n} catch { $failure=$_.Exception; while ($failure) { if ($failure.NativeErrorCode -eq 1223) { exit 1223 }; $failure=$failure.InnerException }; [Console]::Error.WriteLine($_.Exception.Message); exit 1 }`,
        ),
      ],
      {
        windowsHide: true,
        timeout: windowsOperationTimeoutMs,
        maxBuffer: Infinity,
      },
    );
    return result.stdout.trim();
  } catch (error) {
    const failure = error as { code?: string | number; stderr?: string };
    if (failure.code === 1223)
      throw new WindowsOperationCancelled(hostText('launch.errors.cancelled'));
    throw Error(
      hostText('launch.errors.operationFailed', {
        code: failure.code ?? 'timeout',
        details: failure.stderr?.includes('CLIXML')
          ? ''
          : (failure.stderr?.trim().slice(0, 500) ?? ''),
      }),
    );
  }
}

export interface LaunchTask {
  administratorAccount: boolean;
  elevated: boolean;
  sid: string;
  xml: string | null;
  registered: boolean;
  taskElevated: boolean;
  operationsXml?: string | null;
  operationsRegistered?: boolean;
  taskValid?: boolean;
  operationsValid?: boolean;
  legacyTasks?: { name: string; xml: string; elevated: boolean; operations: boolean }[];
}
interface LaunchInspectionRequest {
  prefix: string;
  executable: string;
  arguments: string;
  operationsExecutable: string;
  operationsArguments: string;
}
function elevationHostArguments(
  command: '--inspect-launch' | '--start-operations' | '--start-and-watch-operations',
  request: object,
) {
  return [command, Buffer.from(JSON.stringify(request)).toString('base64')];
}
async function inspectLaunch(
  executable: string,
  request: LaunchInspectionRequest,
): Promise<LaunchTask> {
  try {
    const { stdout } = await execute(
      executable,
      elevationHostArguments('--inspect-launch', request),
      {
        windowsHide: true,
        maxBuffer: Infinity,
      },
    );
    return JSON.parse(stdout) as LaunchTask;
  } catch (error) {
    // execFile's message includes its full command line; expose only the helper's diagnostic.
    const failure = error as { code?: string | number; stderr?: string };
    throw Error(
      hostText('launch.errors.operationFailed', {
        code: failure.code ?? 'invalid-response',
        details: failure.stderr?.trim() ?? '',
      }),
    );
  }
}
interface LaunchRecovery {
  version: 1;
  before: LaunchTask;
  next: Pick<HostSettings, 'startAtLogon' | 'runAsAdministrator'>;
  afterXml?: string | null;
  afterOperationsXml?: string | null;
  committed?: boolean;
}
type LaunchChoices = Pick<HostSettings, 'startAtLogon' | 'runAsAdministrator'>;

// Keep potentially large task XML out of the Windows command line. Verify the exact
// bytes selected before UAC, then deserialize those same bytes as data.
export async function withLaunchXml<T>(
  snapshot: Record<string, string | null>,
  run: (binding: string) => Promise<T>,
) {
  const data = Buffer.from(JSON.stringify(snapshot), 'utf8');
  const digest = createHash('sha256').update(data).digest('hex');
  const file = path.join(tmpdir(), `appdock-launch-${randomUUID()}.json`);
  const fd = fs.openSync(file, 'wx', 0o600);
  try {
    try {
      fs.writeFileSync(fd, data);
    } finally {
      fs.closeSync(fd);
    }
    return await run(`$xmlBytes=[IO.File]::ReadAllBytes(${psString(file)})
$sha=[Security.Cryptography.SHA256]::Create()
try { $xmlHash=[BitConverter]::ToString($sha.ComputeHash($xmlBytes)).Replace('-','') } finally { $sha.Dispose() }
if ($xmlHash -ine '${digest}') { throw 'Task recovery data changed' }
$launchXml=[Text.Encoding]::UTF8.GetString($xmlBytes) | ConvertFrom-Json
`);
  } finally {
    fs.rmSync(file, { force: true });
  }
}

export class WindowsLaunch {
  state: LaunchState;
  private accountAdministrator?: boolean;
  private busy = false;
  private idle: Promise<void> = Promise.resolve();
  private settled?: () => void;
  private lastTask?: LaunchTask;
  recoveryPending = false;
  get isBusy() {
    return this.busy;
  }
  get administratorAccount() {
    return this.accountAdministrator;
  }
  whenIdle() {
    return this.idle;
  }
  private begin() {
    if (this.busy) throw Error(hostText('launch.errors.busySave'));
    this.busy = true;
    this.idle = new Promise((resolve) => (this.settled = resolve));
    this.health?.changed();
  }
  private finish() {
    this.busy = false;
    this.settled?.();
    this.settled = undefined;
    this.health?.changed();
  }
  private readonly prefix: string;
  constructor(
    readonly executable: string,
    readonly directory: string,
    readonly args: string[] = [],
    supported = process.platform === 'win32' && !!executable,
    private readonly run = runPowerShell,
    private readonly health?: { failed(): void; succeeded(): void; changed(): void },
    private readonly recovery?: {
      file: string;
      desiredSaved(next: LaunchRecovery['next']): boolean;
      saveDesired?(next: LaunchRecovery['next'], expected: LaunchChoices): void;
    },
    readonly operationsExecutable = path.win32.join(
      path.win32.dirname(executable),
      'resources',
      'dotnet-host',
      'elevation',
      'AppDock.ElevationHost.exe',
    ),
    private readonly inspect:
      ((request: LaunchInspectionRequest) => Promise<LaunchTask>) | undefined = run ===
      runPowerShell && fs.existsSync(operationsExecutable)
      ? (request) => inspectLaunch(operationsExecutable, request)
      : undefined,
  ) {
    const id = createHash('sha256')
      .update(`${executable.toLowerCase()}\n${directory.toLowerCase()}`)
      .digest('hex')
      .slice(0, 20);
    // Test profiles retain isolated registrations; normal placements share one pair per SID.
    this.prefix = args.some((arg) => arg.startsWith('--test-profile='))
      ? `AppDock.at365-${id}-`
      : 'AppDock.at365-';
    this.state = {
      supported,
      elevated: false,
      registered: false,
      taskElevated: false,
      taskName: '',
      operationsRegistered: false,
      operationsRunning: false,
    };
  }
  private recoveryRecord(): LaunchRecovery | undefined {
    if (!this.recovery || !fs.existsSync(this.recovery.file)) return;
    const record = JSON.parse(fs.readFileSync(this.recovery.file, 'utf8')) as LaunchRecovery;
    if (
      record.version !== 1 ||
      !record.before ||
      !/^S-1-[0-9-]+$/.test(record.before.sid) ||
      (['administratorAccount', 'elevated', 'registered', 'taskElevated'] as const).some(
        (key) => typeof record.before[key] !== 'boolean',
      ) ||
      (record.before.xml !== null && typeof record.before.xml !== 'string') ||
      (record.before.operationsXml != null && typeof record.before.operationsXml !== 'string') ||
      (record.before.operationsRegistered !== undefined &&
        typeof record.before.operationsRegistered !== 'boolean') ||
      (record.afterOperationsXml != null && typeof record.afterOperationsXml !== 'string') ||
      !record.next ||
      typeof record.next.startAtLogon !== 'boolean' ||
      typeof record.next.runAsAdministrator !== 'boolean' ||
      (record.afterXml !== undefined &&
        record.afterXml !== null &&
        typeof record.afterXml !== 'string')
    )
      throw Error(hostText('launch.errors.invalidRecovery'));
    return record;
  }
  private completeRecovery() {
    try {
      if (this.recovery && fs.existsSync(this.recovery.file)) fs.unlinkSync(this.recovery.file);
      this.recoveryPending = false;
    } catch {
      this.recoveryPending = true;
      this.health?.failed();
    }
  }
  private changes(actual: LaunchTask, next: LaunchChoices) {
    return {
      logon:
        !!actual.legacyTasks?.some((task) => !task.operations) ||
        (next.startAtLogon
          ? !actual.registered || actual.taskElevated || actual.taskValid === false
          : !!actual.xml),
      operations:
        !!actual.legacyTasks?.some((task) => task.operations) ||
        (next.runAsAdministrator
          ? !actual.operationsRegistered || actual.operationsValid === false
          : !!actual.operationsXml),
    };
  }
  needsRepair(
    next: LaunchChoices,
    keys: readonly string[] = ['startAtLogon', 'runAsAdministrator'],
  ) {
    const changes = this.lastTask && this.changes(this.lastTask, next);
    return (
      this.recoveryPending ||
      !!this.state.error ||
      (keys.includes('startAtLogon') && !!changes?.logon) ||
      (keys.includes('runAsAdministrator') && !!changes?.operations)
    );
  }
  async checkRecovery(saved: LaunchChoices, inspection?: LaunchState) {
    if (!this.state.supported) return;
    try {
      // The state just inspected can establish a no-op. A repair always reads Windows again.
      if (
        inspection === this.state &&
        this.lastTask &&
        !this.needsRepair(saved) &&
        (!this.recovery ||
          (!fs.existsSync(this.recovery.file) && this.recovery.desiredSaved(saved)))
      ) {
        this.health?.succeeded();
        return;
      }
      await this.repair(saved, false);
    } catch {
      // Startup never waits for UAC and a failed registration never blocks settings or UI.
      this.recoveryPending = !!this.recovery && fs.existsSync(this.recovery.file);
      this.health?.failed();
      this.health?.changed();
    }
  }
  async repair(saved: LaunchChoices, allowElevation = true) {
    if (!this.state.supported) throw Error(hostText('launch.errors.packagedOnly'));
    this.begin();
    try {
      const record = this.recoveryRecord();
      const actual = await this.read();
      if (record && actual.sid !== record.before.sid)
        throw Error(hostText('launch.errors.sameUser'));
      // A durable request is the user's last choice, including OFF. Complete it
      // forward instead of restoring old XML and undoing the requested removal.
      const next = record?.next ?? saved;
      await this.apply(next, actual, allowElevation);
      if (!record && this.recovery && !this.recovery.desiredSaved(saved))
        throw Error(hostText('services.index.settingsChanged'));
      if (record && !this.recovery!.desiredSaved(next)) {
        if (!this.recovery!.saveDesired) throw Error(hostText('launch.errors.recoveryPending'));
        this.recovery!.saveDesired(next, saved);
      }
      this.completeRecovery();
      if (this.recoveryPending) throw Error(hostText('launch.errors.deleteRecovery'));
      this.health?.succeeded();
    } catch (error) {
      this.recoveryPending = !!this.recovery && fs.existsSync(this.recovery.file);
      if (!(error instanceof WindowsOperationCancelled)) this.health?.failed();
      throw error;
    } finally {
      this.finish();
    }
  }
  private context() {
    return `$ErrorActionPreference='Stop'
$identity=[Security.Principal.WindowsIdentity]::GetCurrent()
$sid=$identity.User.Value
$admin=([Security.Principal.WindowsPrincipal]$identity).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
$name=${psString(this.prefix)}+$sid
$service=New-Object -ComObject 'Schedule.Service'
$service.Connect()
$folder=$service.GetFolder('\\')
$task=$null
try { $task=$folder.GetTask($name) } catch { if ($_.Exception.HResult -ne -2147024894) { throw } }
$taskValid=$true
if ($task) {
  $definition=$task.Definition
  $taskUser=$definition.Principal.UserId
  try { if ($taskUser -notmatch '^S-1-') { $taskUser=([Security.Principal.NTAccount]$taskUser).Translate([Security.Principal.SecurityIdentifier]).Value } } catch [Security.Principal.IdentityNotMappedException] { $taskValid=$false }
  if ($definition.Actions.Count -ne 1 -or $definition.Actions.Item(1).Type -ne 0 -or $definition.Actions.Item(1).Path -ine ${psString(this.executable)} -or [string]$definition.Actions.Item(1).Arguments -cne ${psString(this.argumentLine())} -or $taskUser -ine $sid -or $definition.Principal.LogonType -ne 3) { $taskValid=$false }
}
$operationsName=$name+'-operations'
$operations=$null
try { $operations=$folder.GetTask($operationsName) } catch { if ($_.Exception.HResult -ne -2147024894) { throw } }
$operationsValid=$true
if ($operations) {
  $operationDefinition=$operations.Definition
  $operationUser=$operationDefinition.Principal.UserId
  try { if ($operationUser -notmatch '^S-1-') { $operationUser=([Security.Principal.NTAccount]$operationUser).Translate([Security.Principal.SecurityIdentifier]).Value } } catch [Security.Principal.IdentityNotMappedException] { $operationsValid=$false }
  if ($operationDefinition.Actions.Count -ne 1 -or $operationDefinition.Actions.Item(1).Type -ne 0 -or $operationDefinition.Actions.Item(1).Path -ine ${psString(this.operationsExecutable)} -or [string]$operationDefinition.Actions.Item(1).Arguments -cne ${psString(this.operationsArguments())} -or $operationUser -ine $sid -or $operationDefinition.Principal.LogonType -ne 3 -or $operationDefinition.Principal.RunLevel -ne 1) { $operationsValid=$false }
}
${this.legacyInspection()}`;
  }
  private legacyInspection() {
    if (this.prefix !== 'AppDock.at365-') return '$legacyTasks=@()';
    return `$legacyTasks=@()
foreach ($candidate in $folder.GetTasks(1)) {
  $candidateName=[string]$candidate.Name
  if ($candidateName -notmatch ('^AppDock\\.at365-([a-f0-9]{20})-'+[regex]::Escape($sid)+'(-operations)?$')) { continue }
  $legacyHash=$Matches[1]; $isOperation=$Matches[2] -eq '-operations'
  $d=$candidate.Definition
  if ($d.Actions.Count -ne 1 -or $d.Actions.Item(1).Type -ne 0 -or $d.Principal.LogonType -ne 3) { continue }
  $owner=[string]$d.Principal.UserId
  try { if ($owner -notmatch '^S-1-') { $owner=([Security.Principal.NTAccount]$owner).Translate([Security.Principal.SecurityIdentifier]).Value } } catch [Security.Principal.IdentityNotMappedException] { continue }
  if ($owner -ine $sid) { continue }
  $a=$d.Actions.Item(1); $oldExe=[string]$a.Path
  if ($isOperation) {
    $suffix='\\resources\\dotnet-host\\elevation\\AppDock.ElevationHost.exe'
    if (-not $oldExe.EndsWith($suffix,[StringComparison]::OrdinalIgnoreCase) -or $d.Principal.RunLevel -ne 1 -or $d.RegistrationInfo.Description -cne 'AppDock.at365 administrator operations') { continue }
    $oldDirectory=$oldExe.Substring(0,$oldExe.Length-$suffix.Length)
    $oldExe=[IO.Path]::Combine($oldDirectory,'AppDock.at365.exe')
    $expected='"--broker" "$(Arg0)" "$(Arg1)" "'+$oldDirectory+'" "'+$oldExe+'"'
    if ([string]$a.Arguments -cne $expected) { continue }
  } else {
    if ([IO.Path]::GetFileName($oldExe) -ine 'AppDock.at365.exe' -or [string]$a.Arguments -cne '' -or $d.RegistrationInfo.Description -cne 'AppDock.at365 logon startup') { continue }
    $oldDirectory=[IO.Path]::GetDirectoryName($oldExe)
  }
  $sha=[Security.Cryptography.SHA256]::Create()
  try { $hash=([BitConverter]::ToString($sha.ComputeHash([Text.Encoding]::UTF8.GetBytes($oldExe.ToLowerInvariant()+[char]10+$oldDirectory.ToLowerInvariant())))).Replace('-','').ToLowerInvariant().Substring(0,20) } finally { $sha.Dispose() }
  if ($hash -cne $legacyHash) { continue }
  $legacyTasks+=@{name=$candidateName;xml=[string]$candidate.Xml;elevated=($d.Principal.RunLevel -eq 1);operations=$isOperation}
}`;
  }
  private operationsArguments() {
    return ['--broker', '$(Arg0)', '$(Arg1)', this.directory, this.executable]
      .map((arg) => `"${arg.replace(/(\\*)"/g, '$1$1\\"').replace(/(\\+)$/g, '$1$1')}"`)
      .join(' ');
  }
  private restoreOperations(before: LaunchTask) {
    return before.operationsXml
      ? `\n$restoreOperations=$service.NewTask(0)\n$restoreOperations.XmlText=$launchXml.operations
$operationUser=$restoreOperations.Principal.UserId
if ($operationUser -notmatch '^S-1-') { $operationUser=([Security.Principal.NTAccount]$operationUser).Translate([Security.Principal.SecurityIdentifier]).Value }
if ($restoreOperations.Actions.Count -ne 1 -or $restoreOperations.Actions.Item(1).Path -ine ${psString(this.operationsExecutable)} -or [string]$restoreOperations.Actions.Item(1).Arguments -cne ${psString(this.operationsArguments())} -or $operationUser -ine $sid -or $restoreOperations.Principal.LogonType -ne 3 -or $restoreOperations.Principal.RunLevel -ne 1) { throw 'Recovery operations ownership mismatch' }
$null=$folder.RegisterTaskDefinition($operationsName,$restoreOperations,6,$sid,$null,3,'D:P(A;;FA;;;SY)(A;;FA;;;BA)(A;;GRGX;;;'+$sid+')')`
      : '\nif ($operations) { $folder.DeleteTask($operationsName,0) }';
  }
  private argumentLine() {
    // Windows CommandLineToArgvW quoting, including trailing backslashes.
    return this.args
      .map((arg) => `"${arg.replace(/(\\*)"/g, '$1$1\\"').replace(/(\\+)$/g, '$1$1')}"`)
      .join(' ');
  }
  async read(): Promise<LaunchTask> {
    const data = this.inspect
      ? await this.inspect({
          prefix: this.prefix,
          executable: this.executable,
          arguments: this.argumentLine(),
          operationsExecutable: this.operationsExecutable,
          operationsArguments: this.operationsArguments(),
        })
      : (JSON.parse(
          await this.run(`${this.context()}
@{ administratorAccount=${administratorAccountExpression}; elevated=$admin; sid=$sid; xml=$(if ($task) { $task.Xml } else { $null }); registered=($taskValid -and $null -ne $task -and $task.Enabled); taskElevated=($null -ne $task -and $task.Definition.Principal.RunLevel -eq 1); operationsXml=$(if ($operations) { $operations.Xml } else { $null }); operationsRegistered=($operationsValid -and $null -ne $operations -and $operations.Enabled); taskValid=$taskValid; operationsValid=$operationsValid; legacyTasks=@($legacyTasks) } | ConvertTo-Json -Compress -Depth 5`),
        ) as LaunchTask);
    this.lastTask = data;
    this.accountAdministrator = data.administratorAccount;
    this.state = {
      supported: this.state.supported,
      elevated: data.elevated,
      registered: data.registered,
      taskElevated: data.taskElevated,
      taskName: `${this.prefix}${data.sid}`,
      operationsRegistered: !!data.operationsRegistered,
      operationsRunning: this.state.operationsRunning,
      operationsRequested: this.state.operationsRequested,
    };
    return data;
  }
  async refresh(): Promise<LaunchState> {
    if (!this.state.supported) return this.state;
    try {
      await this.read();
    } catch (error) {
      this.state = {
        ...this.state,
        error: hostText('launch.errors.inspectFailed', { error: String(error) }),
      };
    }
    return this.state;
  }
  private async mutate(script: string, elevated: boolean) {
    const body = `try { ${script}\nexit 0 } catch { exit 1 }`;
    if (elevated) {
      // UAC is requested only for this explicit change. Never auto-confirm it.
      // Keep the outer wrapper raw: encoding its already-encoded child again can
      // exceed Windows' command-line limit when restoring an existing task XML.
      await this.run(
        `$ErrorActionPreference='Stop'
$child=Start-Process -FilePath ${psString(powershell())} -Verb RunAs -WindowStyle Hidden -ArgumentList '-NoLogo -NoProfile -NonInteractive -ExecutionPolicy Bypass -EncodedCommand ${encodedScript(body)}' -Wait -PassThru
if ($child.ExitCode -ne 0) { throw 'Windows could not update the startup task' }`,
        false,
      );
    } else await this.run(body);
  }
  private plan(next: LaunchChoices, before: LaunchTask) {
    const changes = this.changes(before, next);
    const elevate =
      !before.elevated &&
      ((changes.operations && (next.runAsAdministrator || !!before.operationsXml)) ||
        (changes.logon && before.taskElevated) ||
        !!before.legacyTasks?.some((task) => task.elevated));
    const registration = this.changes({ ...before, legacyTasks: [] }, next);
    const logon = !registration.logon
      ? ''
      : next.startAtLogon
        ? `\n$definition=$service.NewTask(0)
$definition.RegistrationInfo.Description='AppDock.at365 logon startup'
$definition.Principal.UserId=$sid
$definition.Principal.LogonType=3
$definition.Principal.RunLevel=0
$definition.Settings.Enabled=$true
$definition.Settings.DisallowStartIfOnBatteries=$false
$definition.Settings.StopIfGoingOnBatteries=$false
$definition.Settings.ExecutionTimeLimit='PT0S'
$definition.Settings.MultipleInstances=2
$trigger=$definition.Triggers.Create(9)
$trigger.UserId=$sid
$trigger.Delay='PT3S'
$action=$definition.Actions.Create(0)
$action.Path=${psString(this.executable)}
$action.Arguments=${psString(this.argumentLine())}
$action.WorkingDirectory=${psString(path.win32.dirname(this.executable))}
$null=$folder.RegisterTaskDefinition($name,$definition,6,$sid,$null,3,'D:P(A;;FA;;;SY)(A;;FA;;;BA)(A;;FA;;;'+$sid+')')`
        : '\nif ($task) { $folder.DeleteTask($name,0) }';
    const operations = !registration.operations
      ? ''
      : next.runAsAdministrator
        ? `\n$operationDefinition=$service.NewTask(0)
$operationDefinition.RegistrationInfo.Description='AppDock.at365 administrator operations'
$operationDefinition.Principal.UserId=$sid
$operationDefinition.Principal.LogonType=3
$operationDefinition.Principal.RunLevel=1
$operationDefinition.Settings.Enabled=$true
$operationDefinition.Settings.AllowDemandStart=$true
$operationDefinition.Settings.DisallowStartIfOnBatteries=$false
$operationDefinition.Settings.StopIfGoingOnBatteries=$false
$operationDefinition.Settings.ExecutionTimeLimit='PT0S'
$operationDefinition.Settings.MultipleInstances=0
$operationAction=$operationDefinition.Actions.Create(0)
$operationAction.Path=${psString(this.operationsExecutable)}
$operationAction.Arguments=${psString(this.operationsArguments())}
$operationAction.WorkingDirectory=${psString(path.win32.dirname(this.operationsExecutable))}
$null=$folder.RegisterTaskDefinition($operationsName,$operationDefinition,6,$sid,$null,3,'D:P(A;;FA;;;SY)(A;;FA;;;BA)(A;;GRGX;;;'+$sid+')')`
        : '\nif ($operations) { $folder.DeleteTask($operationsName,0) }';
    const sameUser = `if ([Security.Principal.WindowsIdentity]::GetCurrent().User.Value -ne ${psString(before.sid)}) { throw 'Use the same Windows user for this operation' }\n`;
    // Exact inspected names and unchanged XML only. Revalidate ownership in context,
    // and delete old registrations before creating the shared pair (never duplicate).
    const fingerprint = createHash('sha256')
      .update(
        [...(before.legacyTasks ?? [])]
          .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
          .map(
            (task) => task.name + '\n' + createHash('sha256').update(task.xml).digest('hex') + '\n',
          )
          .join(''),
      )
      .digest('hex');
    // Compare one fixed-size digest instead of embedding arbitrarily many task XML
    // documents into Windows' command line. Re-enumeration is still read-only.
    const cleanup = before.legacyTasks?.length
      ? `
$legacyNames=[string[]]@($legacyTasks | ForEach-Object { $_.name })
[Array]::Sort($legacyNames,[StringComparer]::Ordinal)
$legacyContent=[Text.StringBuilder]::new()
$sha=[Security.Cryptography.SHA256]::Create()
try {
  foreach ($legacyName in $legacyNames) {
    $legacy=@($legacyTasks | Where-Object { $_.name -ceq $legacyName })[0]
    $xmlHash=([BitConverter]::ToString($sha.ComputeHash([Text.Encoding]::UTF8.GetBytes($legacy.xml)))).Replace('-','').ToLowerInvariant()
    [void]$legacyContent.Append($legacyName+[char]10+$xmlHash+[char]10)
  }
  $fingerprint=([BitConverter]::ToString($sha.ComputeHash([Text.Encoding]::UTF8.GetBytes($legacyContent.ToString())))).Replace('-','').ToLowerInvariant()
} finally { $sha.Dispose() }
if ($fingerprint -cne ${psString(fingerprint)}) { throw 'Legacy task changed during repair' }
foreach ($legacy in $legacyTasks) { $folder.DeleteTask($legacy.name,0) }`
      : '';
    return {
      ...changes,
      elevate,
      script: sameUser + this.context() + cleanup + logon + operations,
    };
  }
  private async apply(next: LaunchChoices, before: LaunchTask, allowElevation: boolean) {
    const plan = this.plan(next, before);
    if (!plan.logon && !plan.operations) return before;
    if (plan.elevate) {
      if (!before.administratorAccount) throw Error(hostText('launch.errors.sameAdministrator'));
      if (!allowElevation) throw Error(hostText('launch.errors.repairRequired'));
    }
    await this.mutate(plan.script, plan.elevate);
    const after = await this.read();
    const remaining = this.changes(after, next);
    if (remaining.logon || remaining.operations)
      throw Error(hostText('launch.errors.registrationMismatch'));
    return after;
  }
  async save<T>(
    next: HostSettings,
    previous: HostSettings,
    preflight: () => void,
    commit: () => T,
    force = false,
  ): Promise<T> {
    const changed =
      next.startAtLogon !== previous.startAtLogon ||
      next.runAsAdministrator !== previous.runAsAdministrator;
    // Ordinary settings never retry Windows registration or inherit its recovery lock.
    if (!changed && !force) {
      preflight();
      return commit();
    }
    if (!this.state.supported) throw Error(hostText('launch.errors.packagedOnly'));
    this.begin();
    let receipt: LaunchRecovery | undefined;
    let previousReceipt: Buffer | undefined;
    let started = false;
    const writeReceipt = () => {
      if (this.recovery && receipt) atomicWrite(this.recovery.file, JSON.stringify(receipt));
    };
    try {
      preflight();
      started = true;
      const before = await this.read();
      const plan = this.plan(next, before);
      if (plan.elevate && !before.administratorAccount)
        throw Error(hostText('launch.errors.notAdministrator'));
      if (this.recovery) {
        previousReceipt = fs.existsSync(this.recovery.file)
          ? fs.readFileSync(this.recovery.file)
          : undefined;
        receipt = {
          version: 1,
          before,
          next: { startAtLogon: next.startAtLogon, runAsAdministrator: next.runAsAdministrator },
        };
        atomicWrite(this.recovery.file, JSON.stringify(receipt), { previous: previousReceipt });
      }
      let after: LaunchTask;
      try {
        after = await this.apply(next, before, true);
      } catch (error) {
        if (receipt) {
          try {
            const actual = await this.read();
            if (
              actual.xml === before.xml &&
              JSON.stringify(actual.legacyTasks ?? []) ===
                JSON.stringify(before.legacyTasks ?? []) &&
              (actual.operationsXml ?? null) === (before.operationsXml ?? null)
            ) {
              if (previousReceipt) {
                atomicWrite(this.recovery!.file, previousReceipt);
                this.recoveryPending = true;
              } else this.completeRecovery();
            } else {
              // Even if the process stops before recording after-XML, next is durable.
              this.recoveryPending = true;
            }
          } catch {
            this.recoveryPending = true;
          }
        }
        throw error;
      }
      try {
        preflight();
        const result = commit();
        this.completeRecovery();
        if (!this.recoveryPending) this.health?.succeeded();
        return result;
      } catch (error) {
        // A rejected/failed settings commit must not replay a revoked request later.
        let receiptError: unknown;
        if (receipt) {
          receipt.next = {
            startAtLogon: previous.startAtLogon,
            runAsAdministrator: previous.runAsAdministrator,
          };
          receipt.committed = false;
          try {
            writeReceipt();
          } catch (failure) {
            receiptError = failure;
          }
        }
        try {
          if (
            before.taskValid === false ||
            before.operationsValid === false ||
            before.legacyTasks?.length
          ) {
            await this.apply(previous, after, true);
          } else {
            const restore = plan.logon
              ? before.xml
                ? `\nif ([string]$(if ($task) { $task.Xml } else { '' }) -cne $launchXml.afterLogon) { throw 'Startup task changed during save' }
$null=$folder.RegisterTask($name,$launchXml.logon,6,$sid,$null,3,'D:P(A;;FA;;;SY)(A;;FA;;;BA)(A;;FA;;;'+$sid+')')`
                : `\nif ([string]$(if ($task) { $task.Xml } else { '' }) -cne $launchXml.afterLogon) { throw 'Startup task changed during save' }
if ($task) { $folder.DeleteTask($name,0) }`
              : '';
            const restoreOperations = plan.operations
              ? `\nif ([string]$(if ($operations) { $operations.Xml } else { '' }) -cne $launchXml.afterOperations) { throw 'Operations task changed during save' }` +
                this.restoreOperations(before)
              : '';
            if (restore || restoreOperations) {
              await withLaunchXml(
                {
                  logon: before.xml,
                  operations: before.operationsXml ?? null,
                  afterLogon: after.xml ?? '',
                  afterOperations: after.operationsXml ?? '',
                },
                (binding) =>
                  this.mutate(
                    `if ([Security.Principal.WindowsIdentity]::GetCurrent().User.Value -ne ${psString(before.sid)}) { throw 'Use the same Windows user' }\n` +
                      binding +
                      this.context() +
                      restore +
                      restoreOperations,
                    plan.elevate,
                  ),
              );
              await this.read();
            }
          }
          this.completeRecovery();
          if (this.recoveryPending && receiptError) throw receiptError;
        } catch (rollback) {
          this.recoveryPending = !!this.recovery;
          throw Error(
            hostText('launch.errors.rollbackFailed', {
              error: String(error),
              rollback: String(rollback),
            }),
          );
        }
        throw error;
      }
    } catch (error) {
      if (started && !(error instanceof WindowsOperationCancelled)) this.health?.failed();
      throw error;
    } finally {
      this.finish();
    }
  }
  operationsStartArguments(ownerPid: number, pipeName: string, watch = false) {
    if (
      !this.state.supported ||
      !Number.isSafeInteger(ownerPid) ||
      ownerPid <= 0 ||
      !new RegExp(`^appdock-operations-${ownerPid}-[a-f0-9-]+$`).test(pipeName)
    )
      throw Error(hostText('launch.errors.operationsUnavailable'));
    if (this.run !== runPowerShell || !fs.existsSync(this.operationsExecutable)) return;
    return elevationHostArguments(watch ? '--start-and-watch-operations' : '--start-operations', {
      prefix: this.prefix,
      arguments: this.operationsArguments(),
      ownerPid,
      pipeName,
    });
  }
  async startOperations(ownerPid: number, pipeName: string) {
    const args = this.operationsStartArguments(ownerPid, pipeName);
    if (args) {
      try {
        await execute(this.operationsExecutable, args, {
          windowsHide: true,
          maxBuffer: Infinity,
          timeout: windowsOperationTimeoutMs,
        });
        return;
      } catch (error) {
        const failure = error as { code?: string | number; signal?: string; stderr?: string };
        let diagnostic: unknown;
        try {
          diagnostic = JSON.parse(failure.stderr ?? '').diagnostic;
        } catch {
          // Process startup can fail before the helper writes its diagnostic.
        }
        throw Object.assign(Error(hostText('launch.errors.operationsUnavailable')), {
          code: failure.code,
          signal: failure.signal,
          diagnostic,
        });
      }
    }
    await this.run(`${this.context()}
if (-not $operationsValid -or -not $operations -or -not $operations.Enabled) { throw 'Administrator operations are not configured' }
$null=$operations.Run([string[]]@(${psString(String(ownerPid))},${psString(pipeName)}))`);
  }
}
