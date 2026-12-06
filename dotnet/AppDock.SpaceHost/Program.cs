using System.Runtime.InteropServices;
using System.Text;
using System.Text.Json;

namespace AppDock.SpaceHost;

internal static class Program
{
    [STAThread]
    private static int Main(string[] args)
    {
        Console.InputEncoding = new UTF8Encoding(false);
        Console.OutputEncoding = new UTF8Encoding(false);
        ApplicationConfiguration.Initialize();
        Marshal.ThrowExceptionForHR(Shell.OleInitialize(0));
        try
        {
            if (args.Length != 2 || !uint.TryParse(args[1], out var parent)) return 1;
            Directory.CreateDirectory(args[0]);
            using var server = new NativeServer(new SpaceRoot(args[0]), parent);
            server.Start();
            Application.Run();
            return 0;
        }
        catch (Exception error)
        {
            Console.WriteLine(JsonSerializer.Serialize(new { type = "failed", code = "NATIVE_START", hresult = error.HResult, diagnostic = NativeDiagnostics.Capture(error) }));
            return 1;
        }
        finally { Shell.OleUninitialize(); }
    }
}
