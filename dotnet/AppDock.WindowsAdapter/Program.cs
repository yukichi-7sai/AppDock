using System.Runtime.InteropServices;
using System.Text;
using System.Text.Json;
using AppDock.Runtime;

namespace AppDock.WindowsAdapter;

internal static class Program
{
    private const int AcceptsNotifications = 5;
    [DllImport("shell32.dll")] private static extern int SHQueryUserNotificationState(out int state);

    private static async Task<int> Main(string[] args)
    {
        if (args is ["--list-fonts"] && Console.IsOutputRedirected) {
            try {
                Console.OutputEncoding = new UTF8Encoding(false);
                Console.WriteLine(JsonSerializer.Serialize(InstalledFonts.List(), JsonSerializerOptions.Web));
                return 0;
            } catch (Exception error) {
                NativeDiagnostics.Write("fonts.list", error);
                return 1;
            }
        }
        if (!Console.IsInputRedirected || args is not ["--notification-state"]) return 2;
        try {
            Console.InputEncoding = Encoding.UTF8;
            Console.OutputEncoding = new UTF8Encoding(false);
            var output = Console.Out;
            Console.SetOut(Console.Error);
            await using var peer = new JsonRpcConnection(Console.In, output);
            await peer.ReadAsync((method, _) => {
                if (method != "notifications.state") throw new ArgumentException("Unknown notification query.");
                var hresult = SHQueryUserNotificationState(out var state);
                return Task.FromResult<object?>(new { accepts = hresult >= 0 && state == AcceptsNotifications, hresult });
            });
            return 0;
        } catch (Exception error) {
            NativeDiagnostics.Write("notifications.worker", error);
            return 1;
        }
    }
}
