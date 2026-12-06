using System.ComponentModel;
using System.Text.Json;
using System.Runtime.InteropServices;

// Private host-worker evidence. Never serialize exception messages, stack traces or caller data.
internal static class NativeDiagnostics
{
    internal static T WithWin32<T>(int code, T error) where T : Exception
    { error.Data["win32Error"] = code; return error; }
    internal static void CheckWin32(bool success, Func<Exception> create)
    {
        if (success) return;
        var code = Marshal.GetLastPInvokeError();
        throw WithWin32(code, create());
    }
    internal static Dictionary<string, object?> Capture(Exception error) => Capture(error, new HashSet<Exception>(ReferenceEqualityComparer.Instance));
    private static Dictionary<string, object?> Capture(Exception error, HashSet<Exception> seen)
    {
        if (!seen.Add(error)) return [];
        var result = new Dictionary<string, object?> { ["exceptionType"] = error.GetType().Name, ["hresult"] = error.HResult };
        if (error is Win32Exception windows) result["win32Error"] = windows.NativeErrorCode;
        if (error.Data["win32Error"] is int code) result["win32Error"] = code;
        if (error.Data["diagnostic"] is JsonElement diagnostic) result["diagnostic"] = diagnostic;
        if (error.InnerException is { } cause) result["cause"] = Capture(cause, seen);
        if (error is AggregateException aggregate) result["errors"] = aggregate.InnerExceptions.Select(inner => Capture(inner, seen)).ToArray();
        return result;
    }
    internal static void Write(string stage, Exception error)
    {
        try { Console.Error.WriteLine(JsonSerializer.Serialize(new { stage, diagnostic = Capture(error) })); }
        catch { /* Diagnostic output must not replace the original failure. */ }
    }
}
