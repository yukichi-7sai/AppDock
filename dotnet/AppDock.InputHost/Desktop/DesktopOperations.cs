using System.ComponentModel;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Text.Json;

namespace AppDock.InputHost.Desktop;

internal static class DesktopOperations
{
    public static bool Handles(string method) => method is "desktop.window" or "desktop.processWindow"
        or "desktop.openFolder" or "desktop.displayOff" or "desktop.lock";

    public static void Execute(string method, JsonElement args, CancellationToken token)
    {
        token.ThrowIfCancellationRequested();
        switch (method) {
            case "desktop.window":
                var action = args.GetProperty("action").GetString() switch {
                    "left" => MoveCommand.Left, "right" => MoveCommand.Right, "center" => MoveCommand.Center,
                    "full-height" => MoveCommand.FullHeight, "minimize" => MoveCommand.Minimize,
                    "maximize" => MoveCommand.Maximize, "toggle-maximize" => MoveCommand.ToggleMaximize,
                    "restore" => MoveCommand.Restore, "close" => MoveCommand.Close,
                    _ => throw NativeMessages.Error("native.windowsDesktop.invalidAction", message => new ArgumentException(message))
                };
                using (NativeWindows.PhysicalCoordinates()) new WindowMover(Target(args)).Execute(action, token);
                break;
            case "desktop.processWindow":
                var (name, mode) = ProcessWindows.Parse(args.GetProperty("config"));
                new ProcessWindows(new NativeProcessWindows()).Execute(name, mode, token);
                break;
            case "desktop.openFolder": OpenFolder(Target(args)); break;
            case "desktop.displayOff":
                if (!PostMessage(new nint(0xFFFF), 0x0112, 0xF170, 2)) throw new Win32Exception(Marshal.GetLastWin32Error());
                break;
            case "desktop.lock":
                if (!LockWorkStation()) throw new Win32Exception(Marshal.GetLastWin32Error());
                break;
            default: throw new ArgumentOutOfRangeException(nameof(method));
        }
    }

    private static NativeWindows Target(JsonElement args) => new(
        args.TryGetProperty("gesture", out var gesture) && gesture.ValueKind == JsonValueKind.True,
        args.TryGetProperty("window", out var window) ? window.GetString() : null,
        args.TryGetProperty("process", out var process) ? process.GetString() : null);

    private static void OpenFolder(NativeWindows windows)
    {
        var window = windows.ForegroundWindow();
        if (!windows.IsTarget(window)) throw NativeMessages.Error("native.windowsDesktop.foregroundRequired", message => new InvalidOperationException(message));
        GetWindowThreadProcessId(window, out var pid);
        using var process = Process.GetProcessById((int)pid);
        var file = process.MainModule?.FileName;
        var directory = Path.GetDirectoryName(file);
        if (string.IsNullOrEmpty(directory)) throw NativeMessages.Error("native.windowsDesktop.folderUnavailable", message => new InvalidOperationException(message));
        var start = new ProcessStartInfo(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Windows), "explorer.exe")) { UseShellExecute = false };
        start.ArgumentList.Add(directory);
        using var explorer = Process.Start(start);
    }
    [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(nint window, out uint process);
    [DllImport("user32.dll", SetLastError = true)] private static extern bool LockWorkStation();
    [DllImport("user32.dll", SetLastError = true)] private static extern bool PostMessage(nint window, uint message, nint wParam, nint lParam);
}
