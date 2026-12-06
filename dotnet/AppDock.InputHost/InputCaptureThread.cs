using System.Threading.Channels;
using System.Windows.Threading;

namespace AppDock.InputHost;

internal sealed class InputCaptureThread : IDisposable
{
    private readonly Thread thread;
    private readonly GestureIndicatorNotifications display;
    private readonly Channel<(string Method, object Payload)> notices =
        Channel.CreateUnbounded<(string, object)>(new UnboundedChannelOptions { SingleReader = true, AllowSynchronousContinuations = false });
    // Recognition notices retain every accepted press; only display state may be replaced.
    private readonly Channel<object> indicatorNotices = Channel.CreateBounded<object>(
        new BoundedChannelOptions(1) { FullMode = BoundedChannelFullMode.DropOldest, SingleReader = true });
    private readonly Channel<object> touchpadIndicators = Channel.CreateBounded<object>(
        new BoundedChannelOptions(1) { FullMode = BoundedChannelFullMode.DropOldest, SingleReader = true });
    private readonly Channel<object> practiceNotices = Channel.CreateBounded<object>(
        new BoundedChannelOptions(1) { FullMode = BoundedChannelFullMode.DropOldest, SingleReader = true });
    private readonly TaskCompletionSource<(Dispatcher Dispatcher, InputCaptureEngine Engine)> ready =
        new(TaskCreationOptions.RunContinuationsAsynchronously);
    private int disposed;
    private readonly System.Collections.Concurrent.ConcurrentDictionary<long, (ShortcutPressNotice Press, long At)> presses = new();
    internal InputCaptureThread()
    {
        display = new GestureIndicatorNotifications(payload => indicatorNotices.Writer.TryWrite(payload));
        thread = new Thread(() => {
            InputCaptureEngine? engine = null;
            try {
                var dispatcher = Dispatcher.CurrentDispatcher;
                engine = new InputCaptureEngine(dispatcher, display,
                    (method, payload) => Volatile.Read(ref disposed) == 0 && (method switch {
                        "touchpad.indicator" => touchpadIndicators.Writer.TryWrite(payload),
                        "gestures.practice" => practiceNotices.Writer.TryWrite(payload),
                        _ => notices.Writer.TryWrite((method, payload))
                    }));
                engine.StartMonitoring();
                if (!ready.TrySetResult((dispatcher, engine))) {
                    engine.Dispose();
                    return;
                }
                Dispatcher.Run();
            } catch (Exception error) {
                ready.TrySetException(error);
                NativeDiagnostics.Write("input.capture-thread", error);
            } finally {
                engine?.Dispose();
                notices.Writer.TryComplete();
                indicatorNotices.Writer.TryComplete();
                touchpadIndicators.Writer.TryComplete();
                practiceNotices.Writer.TryComplete();
            }
        }) { IsBackground = true, Name = "AppDock input capture" };
        thread.SetApartmentState(ApartmentState.STA);
        thread.Start();
    }
    internal async Task PumpAsync(Func<string, object, Task> send, CancellationToken token)
    {
        async Task Display(Channel<object> channel, string method)
        {
            await foreach (var payload in channel.Reader.ReadAllAsync(token)) await send(method, payload);
        }
        async Task Inputs()
        {
          await foreach (var notice in notices.Reader.ReadAllAsync(token)) {
            var press = notice.Payload as ShortcutPressNotice ?? (notice.Payload as TouchpadPressNotice)?.Press;
            if (press != null) {
                var now = Environment.TickCount64;
                foreach (var entry in presses) if (now - entry.Value.At > 1500) presses.TryRemove(entry.Key, out _);
                if (presses.Count >= 64) presses.Clear();
                presses[press.PressId] = (press, press.CapturedAt);
            }
            await send(notice.Method, notice.Payload);
          }
        }
        await Task.WhenAll(Inputs(), Display(indicatorNotices, "gestures.indicator"),
            Display(touchpadIndicators, "touchpad.indicator"), Display(practiceNotices, "gestures.practice"));
    }
    internal Task<bool> ActivateAsync(long pressId, string window) => Task.Run(() => {
        if (Volatile.Read(ref disposed) != 0 || !presses.TryRemove(pressId, out var entry) || Environment.TickCount64 - entry.At > 1500 ||
            !long.TryParse(window, out var target) || !long.TryParse(entry.Press.Window, out var source)) return false;
        return ForegroundPermission.Activate(new nint(target), new nint(source), entry.Press.HostProcessId);
    });
    internal async Task<bool> PrepareGestureActivationAsync(string session, string source, string window)
    {
        if (Volatile.Read(ref disposed) != 0 || !long.TryParse(window,out var destination)) return false;
        var state = await ready.Task;
        return await state.Dispatcher.InvokeAsync(() => state.Engine.Gestures.ClaimActivation(session,source,new nint(destination)) != null);
    }
    internal async Task<bool> ActivateGestureAsync(string session, string source, string window)
    {
        if (Volatile.Read(ref disposed) != 0 || !long.TryParse(window,out var destination)) return false;
        var state = await ready.Task;
        var permission = await state.Dispatcher.InvokeAsync(() => state.Engine.Gestures.ConsumeActivation(session,source,new nint(destination)));
        return permission is { } grant && await Task.Run(() =>
            ForegroundPermission.Activate(new nint(destination),grant.Source,grant.Process));
    }
    internal async Task<ShortcutStatus[]> ConfigureAsync(CaptureConfiguration configuration)
    {
        var state = await ready.Task;
        return await state.Dispatcher.InvokeAsync(() => state.Engine.Configure(configuration));
    }
    internal async Task<bool> UpdatePracticeAsync(GesturePracticeRegion? region)
    {
        var state = await ready.Task;
        return await state.Dispatcher.InvokeAsync(() => state.Engine.UpdatePractice(region));
    }
    internal async Task<object?> PaletteAsync(string method, System.Text.Json.JsonElement p, PalettePaste paste, CancellationToken lifetime)
    {
        var state = await ready.Task;
        if (method == "palette.history") {
            var session = p.GetProperty("session").GetString()!;
            var open = await state.Dispatcher.InvokeAsync(() => state.Engine.OpenTarget(session));
            return open == null ? null : await PaletteHistory.ReadAsync(open);
        }
        if (method != "palette.paste")
            return await state.Dispatcher.InvokeAsync(() => state.Engine.PaletteRequest(method, p));
        var id = p.GetProperty("session").GetString()!;
        var confirmed = await state.Dispatcher.InvokeAsync(() => {
            var found = state.Engine.ConfirmedTarget(id);
            return found == null ? ((InputPaletteTarget Target, string Body)?)null : (found, found.Body.ToString());
        });
        if (confirmed is not { } snapshot || !snapshot.Target.IsCurrent()) return "cancelled";
        var item = p.TryGetProperty("item", out var value) ? value.GetString() : null;
        return await paste.SubmitAsync(snapshot.Target, snapshot.Body, p.TryGetProperty("history", out var flag) && flag.GetBoolean(), item, lifetime);
    }
    internal async Task ConfigureGesturesAsync(Configuration configuration)
    {
        var state = await ready.Task;
        await state.Dispatcher.InvokeAsync(() => state.Engine.Gestures.Configure(configuration));
    }
    internal async Task<bool> ValidAsync(string session, string window)
    {
        var state = await ready.Task;
        return await state.Dispatcher.InvokeAsync(() => state.Engine.Gestures.Valid(session, window));
    }
    internal async Task BindAsync(Func<object, Task<System.Text.Json.JsonElement>> invoke, Action<string> cancel,
        Func<object, Task<System.Text.Json.JsonElement>> prepare)
    {
        var state = await ready.Task;
        await state.Dispatcher.InvokeAsync(() => { state.Engine.Gestures.Invoke = invoke; state.Engine.Gestures.Cancel = cancel; state.Engine.Gestures.Prepare = prepare; });
    }
    public void Dispose()
    {
        if (Interlocked.Exchange(ref disposed, 1) != 0) return;
        notices.Writer.TryComplete(); indicatorNotices.Writer.TryComplete(); touchpadIndicators.Writer.TryComplete(); practiceNotices.Writer.TryComplete();
        ready.TrySetException(new ObjectDisposedException(nameof(InputCaptureThread)));
        if (ready.Task.IsCompletedSuccessfully) {
            var state = ready.Task.Result;
            if (!state.Dispatcher.HasShutdownStarted) {
                try {
                    state.Dispatcher.Invoke(() => {
                        state.Engine.Dispose(); state.Dispatcher.BeginInvokeShutdown(DispatcherPriority.Send);
                    });
                }
                catch (Exception error) when (error is TaskCanceledException or OperationCanceledException or InvalidOperationException) { }
            }
        }
        if (Thread.CurrentThread != thread) thread.Join(2000);
    }
}
