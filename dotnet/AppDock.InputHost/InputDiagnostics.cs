using System.Runtime.InteropServices;
using System.Text;

namespace AppDock.InputHost;

// Capture only window identity/state; never titles, paths, text or key arguments.
internal static class InputDiagnostics
{
    internal static object Window(nint window)
    {
        var thread = GetWindowThreadProcessId(window, out var process);
        var name = new StringBuilder(256);
        GetClassName(window, name, name.Capacity);
        return new { window = window.ToInt64().ToString(), processId = process, threadId = thread,
            windowClass = name.ToString(), visible = window != 0 && IsWindowVisible(window) };
    }
    [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(nint window, out uint process);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern int GetClassName(nint window, StringBuilder name, int count);
    [DllImport("user32.dll")] private static extern bool IsWindowVisible(nint window);
}
