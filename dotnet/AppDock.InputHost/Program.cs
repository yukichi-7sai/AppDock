using System.IO;
using System.Text;
using System.Text.Json;
using System.Runtime.InteropServices;
using System.Security.Principal;
using System.Windows;
using AppDock.Runtime;

namespace AppDock.InputHost;
internal static class Program
{
    [DllImport("user32.dll")] private static extern nint GetForegroundWindow();
    private static JsonRpcConnection InputPeer(TextWriter output) => new(Console.In, output,
        error => new { message = NativeMessages.Describe(error), diagnostic = NativeDiagnostics.Capture(error) });

    private static async Task<object?> HandleSend(InputSender sender, string method, JsonElement p, CancellationToken lifetime)
    {
        if (method == "input.cancel") {
            var id = p.GetProperty("id").GetString()!;
            var reason = p.TryGetProperty("reason", out var r) && r.ValueKind == JsonValueKind.String ? r.GetString() : null;
            sender.Cancel(id, reason is "invocation-aborted" or "request-failed" ? reason : "requested");
            return null;
        }
        if (method is "input.sendKeys" or "input.clickMouse" || Desktop.DesktopOperations.Handles(method))
            return await sender.ExecuteAsync(method, p, lifetime);
        throw new ArgumentException("Unknown input method.");
    }

    private static async Task<int> SendOnly(TextWriter output)
    {
        await using var peer = InputPeer(output);
        using var sender = new InputSender(p => { _ = peer.NotifyAsync("input.diagnostic", p); });
        await peer.ReadAsync((method, p) => HandleSend(sender, method, p, peer.Lifetime));
        return 0;
    }

    [STAThread] public static int Main(string[] args)
    {
        try { return Run(args); }
        catch (Exception error) { NativeDiagnostics.Write("input.start", error); return 1; }
    }
    private static int Run(string[] args)
    {
        if (!Console.IsInputRedirected) return 2;
        Console.InputEncoding = Encoding.UTF8; Console.OutputEncoding = new UTF8Encoding(false);
        var output = Console.Out; Console.SetOut(Console.Error);
        if (args.SequenceEqual(new[] { "--send-only" })) return SendOnly(output).GetAwaiter().GetResult();
        if (args.Length != 0) return 2;
        var app = new Application { ShutdownMode = ShutdownMode.OnExplicitShutdown };
        using var palettePaste = new PalettePaste(app.Dispatcher);
        using var capture = new InputCaptureThread();
        _ = Task.Run(async () => {
            TouchpadWindowsController? touchpad = null;
            Task? pumping = null;
            var exitCode = 0;
            try {
                await using var peer = InputPeer(output);
                using var inputSender = new InputSender(p => { _ = peer.NotifyAsync("input.diagnostic", p); });
                touchpad = new TouchpadWindowsController(() => { _ = peer.NotifyAsync("touchpad.changed", new { }); });
                await capture.BindAsync(p => peer.RequestAsync("gestures.invoke", p, peer.Lifetime),
                    id => { _ = peer.NotifyAsync("gestures.cancel", new { session = id }); },
                    p => peer.RequestAsync("gestures.prepare", p, peer.Lifetime));
                pumping = capture.PumpAsync((method, p) => peer.NotifyAsync(method, p), peer.Lifetime);
                try {
                    await peer.ReadAsync(async (method, p) => {
                        if (method == "capture.executionPrivilege") {
                            using var identity = WindowsIdentity.GetCurrent();
                            return new WindowsPrincipal(identity).IsInRole(WindowsBuiltInRole.Administrator) ? "administrator" : "normal";
                        }
                        if (method.StartsWith("palette.", StringComparison.Ordinal)) return await capture.PaletteAsync(method, p, palettePaste, peer.Lifetime);
                        if (method.StartsWith("touchpad.", StringComparison.Ordinal))
                            return await app.Dispatcher.InvokeAsync(() => touchpad.Handle(method, p));
                        if (method == "capture.validTarget") return long.TryParse(p.GetProperty("window").GetString(), out var target) && target != 0 && GetForegroundWindow().ToInt64() == target;
                        if (method.StartsWith("input.", StringComparison.Ordinal))
                            return await HandleSend(inputSender, method, p, peer.Lifetime);
                        if (method == "gestures.valid") return await capture.ValidAsync(p.GetProperty("session").GetString()!,p.GetProperty("window").GetString()!);
                        if (method == "gestures.prepareActivation") return await capture.PrepareGestureActivationAsync(p.GetProperty("session").GetString()!,p.GetProperty("source").GetString()!,p.GetProperty("window").GetString()!);
                        if (method == "gestures.activate") return await capture.ActivateGestureAsync(p.GetProperty("session").GetString()!,p.GetProperty("source").GetString()!,p.GetProperty("window").GetString()!);
                        if (method == "capture.practice")
                            return await capture.UpdatePracticeAsync(p.GetProperty("practice").Deserialize<GesturePracticeRegion>(JsonRpcConnection.Json));
                        if (method == "capture.sync") {
                            var configuration = p.Deserialize<CaptureConfiguration>(JsonRpcConnection.Json) ?? throw new ArgumentException("Missing capture configuration.");
                            return await capture.ConfigureAsync(configuration);
                        }
                        if (method == "capture.activate") return await capture.ActivateAsync(p.GetProperty("pressId").GetInt64(), p.GetProperty("window").GetString()!);
                        if (method != "gestures.sync") throw new ArgumentException("Unknown input method.");
                        var config = p.Deserialize<Configuration>(JsonRpcConnection.Json) ?? throw new ArgumentException("Missing configuration.");
                        await capture.ConfigureGesturesAsync(config);
                        return null;
                    });
                } finally {
                    capture.Dispose();
                    if (pumping is not null) {
                        try { await pumping; }
                        catch (OperationCanceledException) when (peer.Lifetime.IsCancellationRequested) { }
                    }
                }
            } catch (OperationCanceledException) { }
            catch (Exception e) { exitCode = 1; NativeDiagnostics.Write("input.worker", e); }
            finally {
                capture.Dispose();
                try {
                    await app.Dispatcher.InvokeAsync(() => { touchpad?.Dispose(); app.Shutdown(exitCode); });
                } catch (Exception error) when (error is TaskCanceledException or OperationCanceledException or InvalidOperationException) {
                    touchpad?.Dispose();
                }
            }
        });
        return app.Run();
    }
}
