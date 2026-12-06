using AppDock.SDK;
using System.Runtime.InteropServices;
using System.Text.Json;

namespace AppDock.InputHost;

internal sealed class InputSender : IDisposable
{
    private readonly Action<object>? diagnostic;
    public InputSender() { }
    internal InputSender(Action<object> diagnostic) { this.diagnostic = diagnostic; }
    private readonly object sync = new();
    private readonly Dictionary<string, CancellationTokenSource> pending = [];
    private readonly HashSet<string> cancelled = [];
    private readonly Dictionary<string, string> cancellationReasons = [];
    private readonly Queue<string> cancellationOrder = [];
    private readonly SemaphoreSlim gate = new(1, 1);
    private bool disposed;
    private static readonly int[] HeldModifiers = [0x10, 0x11, 0x12, 0x5B, 0x5C];

    public void Cancel(string id, string reason = "requested")
    {
        lock (sync) {
            if (cancelled.Add(id)) { cancellationOrder.Enqueue(id); cancellationReasons[id] = reason; }
            while (cancellationOrder.Count > 256) { var old = cancellationOrder.Dequeue(); cancelled.Remove(old); cancellationReasons.Remove(old); }
            if (pending.TryGetValue(id, out var cts)) cts.Cancel();
        }
    }
    public async Task<object> ExecuteAsync(string method, JsonElement p, CancellationToken lifetime)
    {
        var id = p.GetProperty("id").GetString()!;
        using var cts = CancellationTokenSource.CreateLinkedTokenSource(lifetime);
        lock (sync) {
            if (disposed || cancelled.Contains(id)) cts.Cancel();
            if (!pending.TryAdd(id, cts)) throw new ArgumentException("Duplicate input request.");
        }
        var entered = false;
        var began = Environment.TickCount64;
        var stage = "queued";
        string? reason = null;
        nint target = 0, expected = 0;
        var submitted = false;
        uint sentCount = 0;
        var eventCount = 0;
        int? win32Error = null;
        void Trace(string status) => diagnostic?.Invoke(new { component = "sender", id, stage, status, reason,
            elapsedMs = Environment.TickCount64 - began, expectedWindow = expected.ToInt64().ToString(),
            target = InputDiagnostics.Window(target), foreground = InputDiagnostics.Window(GetForegroundWindow()),
            submitted, sentCount, eventCount, win32Error });
        Exception Failure(string why, string key) { reason = why; return NativeMessages.Error(key, text => new InvalidOperationException(text)); }
        OperationCanceledException TargetChanged(string why) { reason = why; return new OperationCanceledException(); }
        void ValidateTarget() {
            if (GetForegroundWindow() != target || !IsWindowVisible(target)) throw TargetChanged("foreground-changed");
        }
        try {
            Trace("started");
            var token = cts.Token;
            token.ThrowIfCancellationRequested();
            await gate.WaitAsync(token);
            entered = true;
            if (Desktop.DesktopOperations.Handles(method)) {
                stage = "desktop-operation";
                await Task.Run(() => Desktop.DesktopOperations.Execute(method, p, token), token);
                return new { ok = true };
            }
            stage = "target-check";
            target = GetForegroundWindow();
            // System key chords (for example Win+E) also work with the desktop focused.
            if (target == 0 || !IsWindowVisible(target)) throw TargetChanged("foreground-unavailable");
            expected = new nint(long.Parse(p.GetProperty("window").GetString()!));
            if (expected != 0 && expected != target) throw TargetChanged("start-target-changed");
            InputKeyChord? chord = method == "input.sendKeys" ? InputKeyChord.Parse(p.GetProperty("keys").GetString()!) : null;
            MouseClick? mouse = method == "input.clickMouse" ? MouseClick.Parse(p.GetProperty("button").GetString(), GetSystemMetrics(23) != 0) : null;
            if (chord is null && mouse is null) throw NativeMessages.Error("native.input.unsupportedOperation", text => new ArgumentException(text));
            var start = Environment.TickCount64;
            var waiting = false;
            while (chord is null && HeldModifiers.Any(Pressed)) {
                stage = "held-key-wait";
                if (!waiting) {
                    waiting = true;
                    diagnostic?.Invoke(new { component = "sender", id, stage, status = "waiting",
                        heldModifiers = new[] { "Shift", "Ctrl", "Alt", "LWin", "RWin" }.Where((_, i) => Pressed(HeldModifiers[i])).ToArray(),
                        elapsedMs = Environment.TickCount64 - began });
                }
                await Task.Delay(25, token);
                ValidateTarget();
                if (Environment.TickCount64 - start >= 2000) throw Failure("held-keys-timeout", "native.input.releaseModifiers");
            }
            if (chord?.Symbol is char symbol)
                chord = chord.ResolveSymbol(VkKeyScanEx(symbol, GetKeyboardLayout(GetWindowThreadProcessId(target, out _))));
            stage = "before-send";
            Trace("ready");
            token.ThrowIfCancellationRequested();
            ValidateTarget();
            stage = "os-submit";
            if (mouse is { } click) {
                if (Pressed(click.Key)) throw Failure("mouse-button-held", "native.input.releaseMouseButton");
                var events = new[] { MouseEvent(click.Down, click.Data), MouseEvent(click.Up, click.Data) };
                eventCount = events.Length; submitted = true;
                sentCount = SendInput((uint)events.Length, events, Marshal.SizeOf<Input>());
                if (sentCount != events.Length) {
                    win32Error = Marshal.GetLastPInvokeError();
                    if (sentCount == 1) SendInput(1, [events[1]], Marshal.SizeOf<Input>());
                    throw Failure("partial-send", "native.input.partialSend");
                }
            } else if (chord is not null) {
                var events = ChordEvents(chord, Pressed);
                eventCount = events.Length;
                submitted = true;
                var sent = SendInput((uint)events.Length, events, Marshal.SizeOf<Input>());
                sentCount = sent;
                if (sent != events.Length) {
                    win32Error = Marshal.GetLastPInvokeError();
                    // Releases mirror the presses in reverse order. Only finish outstanding presses.
                    var outstanding = Math.Min((int)sent, events.Length - (int)sent);
                    if (outstanding > 0) SendInput((uint)outstanding, events[^outstanding..], Marshal.SizeOf<Input>());
                    throw Failure("partial-send", "native.input.partialSend");
                }
            }
            reason = "completed"; Trace("success");
            return new { ok = true };
        } catch (OperationCanceledException) {
            lock (sync) reason ??= cancellationReasons.GetValueOrDefault(id) ?? (disposed ? "sender-stopped" : lifetime.IsCancellationRequested ? "connection-closed" : "requested");
            Trace("cancelled"); return new { ok = false, code = "CANCELLED", message = NativeMessages.Message("native.input.cancelled") };
        }
        catch (Exception error) when (Desktop.DesktopOperations.Handles(method)) {
            reason = "desktop-operation-failed"; Trace("failed");
            return new { ok = false, code = error is ArgumentException ? "INVALID_ARGUMENT" : "INPUT_FAILED",
                message = NativeMessages.Describe(error) is NativeMessage translated ? translated : NativeMessages.Message("native.input.failed"),
                diagnostic = NativeDiagnostics.Capture(error), stage };
        }
        catch (ArgumentException) { reason = "invalid-arguments"; Trace("failed"); return new { ok = false, code = "INVALID_ARGUMENT", message = NativeMessages.Message("native.input.invalidArguments") }; }
        catch (Exception error) {
            reason ??= "input-error";
            if (win32Error is int code) error.Data["win32Error"] = code;
            Trace("failed");
            return new { ok = false, code = "INPUT_FAILED", message = NativeMessages.Message("native.input.failed"),
                diagnostic = NativeDiagnostics.Capture(error), stage, submitted, sentCount, eventCount };
        }
        finally { if (entered) gate.Release(); lock (sync) pending.Remove(id); }
    }
    private static bool Pressed(int key) => (GetAsyncKeyState(key) & 0x8000) != 0;
    private static Input[] ChordEvents(InputKeyChord chord, Func<int, bool> pressed)
    {
        // Win can also be the entire shortcut. Repeat the held side and leave its release to the user.
        if (chord.Key == 0x5B) {
            if (pressed(0x5B)) return [KeyEvent(0x5B, false, true)];
            if (pressed(0x5C)) return [KeyEvent(0x5C, false, true)];
        }
        var addedModifiers = chord.Modifiers.Where(key => !pressed(key) && !(key == 0x5B && pressed(0x5C))).ToArray();
        var events = new List<Input>();
        foreach (var modifier in addedModifiers) events.Add(KeyEvent(modifier, false, modifier == 0x5B));
        events.Add(KeyEvent(chord.Key, false, chord.Extended));
        events.Add(KeyEvent(chord.Key, true, chord.Extended));
        foreach (var modifier in addedModifiers.Reverse()) events.Add(KeyEvent(modifier, true, modifier == 0x5B));
        return events.ToArray();
    }
    internal static bool PasteKeysHeld() => HeldModifiers.Any(Pressed) || Pressed(0x56);
    internal static void SubmitPasteShortcut()
    {
        var events = new[] { KeyEvent(0x11, false, false), KeyEvent(0x56, false, false), KeyEvent(0x56, true, false), KeyEvent(0x11, true, false) };
        var sent = SendInput(4, events, Marshal.SizeOf<Input>());
        if (sent == 4) return;
        var win32Error = Marshal.GetLastPInvokeError();
        if (sent > 0) {
            var releases = sent == 2 ? events[2..] : events[3..];
            SendInput((uint)releases.Length, releases, Marshal.SizeOf<Input>());
        }
        var error = NativeMessages.Error("native.input.pasteKeyFailed", text => new InvalidOperationException(text));
        error.Data["win32Error"] = win32Error;
        throw error;
    }
    public void Dispose() { lock (sync) { disposed = true; foreach (var cts in pending.Values) cts.Cancel(); } }
    private static Input KeyEvent(ushort key, bool up, bool extended) => new() {
        Type = 1, Data = new InputUnion { Keyboard = new KeyboardInput { Key = key, Flags = (up ? 2u : 0) | (extended ? 1u : 0), Extra = GestureEngine.InputMarker } }
    };
    private static Input MouseEvent(uint flags, uint data) => new() {
        Type = 0, Data = new InputUnion { Mouse = new MouseInput { Flags = flags, Data = data, Extra = GestureEngine.InputMarker } }
    };
    [DllImport("user32.dll")] private static extern int GetSystemMetrics(int index);
    [StructLayout(LayoutKind.Sequential)] private struct Input { public uint Type; public InputUnion Data; }
    [StructLayout(LayoutKind.Explicit)] private struct InputUnion { [FieldOffset(0)] public KeyboardInput Keyboard; [FieldOffset(0)] public MouseInput Mouse; }
    [StructLayout(LayoutKind.Sequential)] private struct KeyboardInput { public ushort Key, Scan; public uint Flags, Time; public nuint Extra; }
    [StructLayout(LayoutKind.Sequential)] private struct MouseInput { public int X, Y; public uint Data, Flags, Time; public nuint Extra; }
    [DllImport("user32.dll")] private static extern nint GetForegroundWindow();
    [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(nint window, out uint process);
    [DllImport("user32.dll")] private static extern nint GetKeyboardLayout(uint thread);
    [DllImport("user32.dll", EntryPoint = "VkKeyScanExW", CharSet = CharSet.Unicode)] private static extern short VkKeyScanEx(char character, nint layout);
    [DllImport("user32.dll")] private static extern bool IsWindowVisible(nint window);
    [DllImport("user32.dll")] private static extern short GetAsyncKeyState(int key);
    [DllImport("user32.dll", SetLastError = true)] private static extern uint SendInput(uint count, Input[] inputs, int size);
}
