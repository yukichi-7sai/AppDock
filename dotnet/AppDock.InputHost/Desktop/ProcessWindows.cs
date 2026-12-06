using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text.Json;

namespace AppDock.InputHost.Desktop;

internal enum ProcessWindowAction { Minimize, Restore, Toggle }
internal readonly record struct ProcessWindowTarget(nint Handle, int ProcessId);

internal interface IProcessWindowSystem
{
    IReadOnlyList<ProcessWindowTarget> Find(string processName);
    bool IsCurrent(ProcessWindowTarget target);
    bool IsMinimized(nint window);
    void Request(nint window, ProcessWindowAction action);
}

internal sealed class ProcessWindows(IProcessWindowSystem system)
{
    internal static string NormalizeName(string value)
    {
        var name = value.Trim();
        if (name.EndsWith(".exe", StringComparison.OrdinalIgnoreCase)) name = name[..^4];
        if (string.IsNullOrWhiteSpace(name) || name is "." or ".." ||
            name.IndexOfAny(['\\', '/', ':', '*', '?', '"', '<', '>', '|']) >= 0 || name.Any(char.IsControl))
            throw NativeMessages.Error("native.windowsDesktop.invalidProcessName", message => new ArgumentException(message));
        return name;
    }

    internal static (string Name, ProcessWindowAction Action) Parse(JsonElement config)
    {
        if (config.ValueKind != JsonValueKind.Object ||
            config.EnumerateObject().Any(p => p.Name is not ("processName" or "action")) ||
            !config.TryGetProperty("processName", out var name) || name.ValueKind != JsonValueKind.String ||
            !config.TryGetProperty("action", out var action) || action.ValueKind != JsonValueKind.String)
            throw NativeMessages.Error("native.windowsDesktop.processConfigRequired", message => new ArgumentException(message));
        var mode = action.GetString() switch {
            "minimize" => ProcessWindowAction.Minimize,
            "restore" => ProcessWindowAction.Restore,
            "toggle" => ProcessWindowAction.Toggle,
            _ => throw NativeMessages.Error("native.windowsDesktop.invalidProcessAction", message => new ArgumentException(message))
        };
        return (NormalizeName(name.GetString()!), mode);
    }

    public void Execute(string processName, ProcessWindowAction action, CancellationToken token)
    {
        token.ThrowIfCancellationRequested();
        var name = NormalizeName(processName);
        if (!Enum.IsDefined(action)) throw NativeMessages.Error("native.windowsDesktop.invalidAction", message => new ArgumentException(message));
        foreach (var target in system.Find(name)) {
            token.ThrowIfCancellationRequested();
            if (!system.IsCurrent(target)) continue;
            var requested = action == ProcessWindowAction.Toggle
                ? (system.IsMinimized(target.Handle) ? ProcessWindowAction.Restore : ProcessWindowAction.Minimize)
                : action;
            token.ThrowIfCancellationRequested();
            if (system.IsCurrent(target)) system.Request(target.Handle, requested);
        }
    }
}

internal sealed class NativeProcessWindows : IProcessWindowSystem
{
    public IReadOnlyList<ProcessWindowTarget> Find(string processName)
    {
        var result = new List<ProcessWindowTarget>();
        var processes = Process.GetProcessesByName(processName);
        try {
            foreach (var process in processes) {
                try {
                    var handle = process.MainWindowHandle;
                    if (handle != 0) result.Add(new(handle, process.Id));
                } catch (InvalidOperationException) {
                    // A process that exited during enumeration is no longer a target.
                }
            }
        } finally {
            foreach (var process in processes) process.Dispose();
        }
        return result;
    }

    public bool IsCurrent(ProcessWindowTarget target)
    {
        GetWindowThreadProcessId(target.Handle, out var processId);
        return processId == target.ProcessId && IsWindowVisible(target.Handle);
    }
    public bool IsMinimized(nint window) => IsIconic(window);
    public void Request(nint window, ProcessWindowAction action)
    {
        // Match Invoke-MinimizeWindow: SW_MINIMIZE / SW_RESTORE, with foreground requested on restore.
        if (!ShowWindowAsync(window, action == ProcessWindowAction.Minimize ? 6 : 9))
            throw NativeMessages.Error("native.windowsDesktop.processRequestFailed", message => new InvalidOperationException(message));
        if (action == ProcessWindowAction.Restore) SetForegroundWindow(window);
    }
    [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(nint window, out uint processId);
    [DllImport("user32.dll")] private static extern bool IsWindowVisible(nint window);
    [DllImport("user32.dll")] private static extern bool IsIconic(nint window);
    [DllImport("user32.dll")] private static extern bool ShowWindowAsync(nint window, int command);
    [DllImport("user32.dll")] private static extern bool SetForegroundWindow(nint window);
}
