using System.Buffers.Binary;
using System.IO;
using System.ComponentModel;
using System.Runtime.InteropServices;
using System.Windows.Interop;
using System.Windows.Threading;
using System.Text.Json;

namespace AppDock.InputHost;

internal sealed record TouchpadPressNotice(string Gesture, ShortcutPressNotice Press, TouchpadIndicatorSnapshot? Indicator = null);
internal sealed record TouchpadCapture(nint Window, string Context, uint HostProcessId, CommandTargetContext Target);
[StructLayout(LayoutKind.Sequential)] internal readonly record struct TouchpadPoint(int X, int Y);
internal sealed record TouchpadIndicatorPlacement(TouchpadPoint Origin, TouchpadPoint WindowCenter, TouchpadPoint MonitorCenter);
internal sealed record TouchpadIndicatorItem(long Session, string Gesture, string Phase, string Window, string Context,
    CommandTargetContext Target, TouchpadIndicatorPlacement Placement);
internal sealed record TouchpadIndicatorSnapshot(int Revision, long Sequence, TouchpadIndicatorItem[] Items);

/// <summary>Background Raw Input receiver. Windows retains cursor, scrolling, and gesture ownership.</summary>
internal sealed class RawTouchpadInput : IDisposable
{
    private readonly HwndSource window;
    private readonly Func<TouchpadCapture?> capture;
    private readonly Action<string, TouchpadCapture, int, TouchpadIndicatorSnapshot> emit;
    private readonly Action<object> status;
    private readonly Action<TouchpadIndicatorSnapshot> indicator;
    private readonly Dictionary<nint, Device?> devices = new();
    private RawTouchpadConfiguration? configuration;
    private string configurationKey = "", lastStatus = "";
    private bool registered, disposed, cursorCheckQueued;
    private readonly Func<TouchpadPoint?> cursorPosition = ReadCursorPosition;
    private uint configuredSince;
    private string? error;
    private long nextSession, indicatorSequence;
    private TouchpadIndicatorSnapshot lastIndicator = new(0, 0, []);
    private GesturePracticeRegion? practiceRegion;
    internal bool PracticeReady => practiceRegion != null && registered;
    internal Action<GesturePracticeNotice>? PracticeChanged;
    internal void SetPractice(GesturePracticeRegion? next)
    {
        practiceRegion = next;
        foreach (var device in devices.Values.OfType<Device>())
            if (device.Practice != null && device.Practice.Token != next?.Token) CancelDevice(device);
    }
    private sealed class Device(HidTouchpadDescriptor descriptor, TouchpadRecognition recognition)
    {
        internal readonly HidTouchpadDescriptor Descriptor = descriptor;
        internal TouchpadRecognition Recognition = recognition;
        internal TouchpadCapture? Target;
        internal long Session;
        internal TouchpadIndicatorPlacement? Placement;
        internal TouchpadPoint? CursorOrigin;
        internal GesturePracticeSession? Practice;
    }
    internal RawTouchpadInput(Func<TouchpadCapture?> capture, Action<string, TouchpadCapture, int, TouchpadIndicatorSnapshot> emit,
        Action<object> status, Action<TouchpadIndicatorSnapshot> indicator)
    {
        this.capture = capture; this.emit = emit; this.status = status; this.indicator = indicator;
        window = new HwndSource(new HwndSourceParameters("AppDock Raw Touchpad") { ParentWindow = new nint(-3), Width = 0, Height = 0, WindowStyle = 0 });
        window.AddHook(Message);
    }
    internal void Configure(RawTouchpadConfiguration? next)
    {
        var key = JsonSerializer.Serialize(next);
        if (key == configurationKey) return;
        configurationKey = key; configuration = next;
        Cancel();
        foreach (var device in devices.Values.OfType<Device>())
            device.Recognition = new(next?.MoveMm ?? 5, next?.PreMoveMm ?? 5, next?.TapMs ?? 300, next?.SwipeTiming ?? "immediate");
        if (next?.Enabled == true && !registered) {
            registered = RegisterRawInputDevices([new(0x0d, 0x05, 0x2100, window.Handle)], 1, (uint)Marshal.SizeOf<RawDevice>());
            if (!registered) error = new Win32Exception(Marshal.GetLastWin32Error()).Message;
            else { error = null; Enumerate(); }
        } else if (next?.Enabled != true && registered) {
            if (RegisterRawInputDevices([new(0x0d, 0x05, 1, 0)], 1, (uint)Marshal.SizeOf<RawDevice>())) registered = false;
        }
        Publish();
    }
    internal bool NeedsKeyboard => configuration is { Enabled: true } &&
        (configuration.SwipeTiming == "release" || configuration.Gestures.Any(id => id.EndsWith(".click", StringComparison.Ordinal)));
    internal bool NeedsMouse => NeedsKeyboard;
    private static TouchpadPoint? ReadCursorPosition() => GetCursorPos(out var point) ? point : null;
    private static void CancelDevice(Device device)
    {
        device.Practice?.Finish("cancelled"); device.Practice = null;
        device.Recognition.Cancel(); device.Target = null; device.CursorOrigin = null; device.Descriptor.ResetFrame();
    }
    private bool CursorChanged(Device device, TouchpadPoint? position)
    {
        if (!NeedsMouse || !device.Recognition.CancellableFromInput || position == null) return false;
        if (device.CursorOrigin is { } origin) return origin != position.Value;
        device.CursorOrigin = position;
        return false;
    }
    private void CheckCursor()
    {
        if (!NeedsMouse) return;
        var position = cursorPosition();
        var changed = false;
        foreach (var device in devices.Values.OfType<Device>()) {
            if (!device.Recognition.Waiting || !CursorChanged(device, position)) continue;
            CancelDevice(device); changed = true;
        }
        if (changed) PublishIndicator();
    }
    internal void MouseMoved()
    {
        if (disposed || !NeedsMouse || !devices.Values.OfType<Device>().Any(device => device.Recognition.Waiting)) return;
        // A low-level hook runs before Windows applies the proposed position. Observe the
        // actual cursor now and once after returning to the message loop, never the proposal.
        CheckCursor();
        if (cursorCheckQueued) return;
        cursorCheckQueued = true;
        window.Dispatcher.BeginInvoke(DispatcherPriority.Input, new Action(() => {
            cursorCheckQueued = false;
            if (!disposed) CheckCursor();
        }));
    }
    internal void CancelFromKeyboard()
    {
        var changed = false;
        foreach (var device in devices.Values.OfType<Device>()) {
            if (!device.Recognition.CancelFromInput()) continue;
            CancelDevice(device); changed = true;
        }
        if (changed) {
            configuredSince = unchecked((uint)Environment.TickCount64);
            PublishIndicator();
        }
    }
    internal void Cancel()
    {
        configuredSince = unchecked((uint)Environment.TickCount64);
        foreach (var device in devices.Values.OfType<Device>()) CancelDevice(device);
        PublishIndicator();
    }
    private TouchpadIndicatorSnapshot PublishIndicator()
    {
        var items = configuration?.Enabled == true && configuration.IndicatorEnabled
            ? devices.Values.OfType<Device>().Where(device => device.Target != null && device.Placement != null)
                .Select(device => (Device: device, Preview: device.Recognition.Preview))
                .Where(row => row.Preview != null && (row.Preview.Phase == "neutral"
                    ? configuration.Gestures.Any(id => !id.EndsWith(".tap", StringComparison.Ordinal) && !id.EndsWith(".click", StringComparison.Ordinal) && id.Split('.')[0] == row.Preview.Gesture.Split('.')[0])
                    : configuration.Gestures.Contains(row.Preview.Gesture)))
                .Select(row => new TouchpadIndicatorItem(row.Device.Session, row.Preview!.Gesture, row.Preview.Phase,
                    row.Device.Target!.Window.ToInt64().ToString(), row.Device.Target.Context, row.Device.Target.Target, row.Device.Placement!)).ToArray()
            : [];
        var revision = configuration?.Revision ?? 0;
        if (revision != lastIndicator.Revision || !items.SequenceEqual(lastIndicator.Items)) {
            lastIndicator = new(revision, ++indicatorSequence, items);
            indicator(lastIndicator);
        }
        return lastIndicator;
    }
    private static TouchpadIndicatorPlacement Placement(nint target)
    {
        GetCursorPos(out var origin);
        var monitor = new MonitorInfo { Size = Marshal.SizeOf<MonitorInfo>() };
        var center = GetMonitorInfo(MonitorFromPoint(origin, 2), ref monitor)
            ? new TouchpadPoint((int)(((long)monitor.Bounds.Left + monitor.Bounds.Right) / 2), (int)(((long)monitor.Bounds.Top + monitor.Bounds.Bottom) / 2)) : origin;
        var windowCenter = !GestureTarget.IsDesktop(target) && GetWindowRect(target, out var rect)
            ? new TouchpadPoint((int)(((long)rect.Left + rect.Right) / 2), (int)(((long)rect.Top + rect.Bottom) / 2)) : center;
        return new(origin, windowCenter, center);
    }
    private void Enumerate()
    {
        uint count = 0;
        var size = (uint)Marshal.SizeOf<DeviceList>();
        if (GetRawInputDeviceList(null, ref count, size) == uint.MaxValue) return;
        var list = new DeviceList[count];
        var read = GetRawInputDeviceList(list, ref count, size);
        if (read == uint.MaxValue) return;
        foreach (var row in list.Take((int)read)) if (row.Type == 2) Open(row.Handle);
    }
    private Device? Open(nint handle)
    {
        if (devices.TryGetValue(handle, out var existing)) return existing;
        Device? device = null;
        try {
            var descriptor = HidTouchpadDescriptor.Open(handle);
            if (descriptor != null) device = new(descriptor, new(configuration?.MoveMm ?? 5, configuration?.PreMoveMm ?? 5, configuration?.TapMs ?? 300, configuration?.SwipeTiming ?? "immediate"));
        } catch (Exception failure) { error = failure.Message; }
        devices[handle] = device; Publish(); return device;
    }
    private void Publish()
    {
        var value = new { registered, devices = devices.Values.Count(value => value != null), error };
        var key = JsonSerializer.Serialize(value);
        if (key != lastStatus) { lastStatus = key; status(value); }
    }
    private void ProcessFrame(Device device, IReadOnlyList<TouchpadContact> frame)
    {
        if (configuration?.Enabled != true) return;
        CheckCursor();
        var recognition = device.Recognition;
        var waiting = recognition.Waiting;
        var previousDistance = recognition.PracticeDistance;
        var gesture = recognition.Frame(frame, Environment.TickCount64, device.Descriptor.IntegratedButton);
        if (!waiting && recognition.Waiting) {
            device.Target = capture(); device.Session = ++nextSession;
            var cursor = NeedsMouse || practiceRegion != null ? cursorPosition() : null;
            device.CursorOrigin = NeedsMouse ? cursor : null;
            if (practiceRegion is { } region && PracticeChanged != null && device.Target is { } target && cursor is { } position) {
                var point = new GesturePoint(position.X, position.Y);
                if (target.Window.ToInt64().ToString() == region.Window && region.Contains(GestureTarget.At(point), point)) {
                    device.Practice = new(region.Token, configuration.MoveMm, PracticeChanged);
                    recognition.Practicing = true;
                }
            }
            device.Placement = device.Practice == null && configuration.IndicatorEnabled && device.Target is { } captured ? Placement(captured.Window) : null;
        }
        if (device.Target is { } current && GetForegroundWindow() != current.Window) CancelDevice(device);
        if (device.Practice != null) gesture ??= recognition.ConfirmedPracticeSwipe;
        var display = PublishIndicator();
        // Frame resets recognition on full release. Check the retained cursor origin before
        // dispatch as well, even when no move notification was delivered in between frames.
        if (gesture != null && device.Target is { } source) {
            var valid = !CursorChanged(device, NeedsMouse ? cursorPosition() : null) && TouchpadInputLease.Accepts(configuration.WindowsGeneration);
            var connected = configuration.Gestures.Contains(gesture);
            if (device.Practice is { } trial) {
                var distance = recognition.Fingers == 0 ? previousDistance : recognition.PracticeDistance;
                trial.Update(!valid ? "cancelled" : connected ? "confirmed" : "unconnected", gesture,
                    gesture.StartsWith("three.") ? 3 : 4, distance);
            } else if (valid && connected) emit(gesture, source, configuration.Revision, display);
        } else if (device.Practice is { } practice) {
            if (!recognition.Waiting) practice.Finish(recognition.ThirdDirection ? "third" : "cancelled");
            else if (!recognition.ClickMode || recognition.ClickPending) {
                var path = recognition.ClickPending ? "click" : recognition.StrokePath;
                var id = path == "" ? "" : (recognition.Fingers == 3 ? "three." : "four.") + path;
                var phase = id != "" && !configuration.Gestures.Contains(id) ? "unconnected"
                    : recognition.Releasing ? "latched" : id == "" || recognition.ClickPending ? "tracking" : "ready";
                practice.Update(phase, id, recognition.Fingers, recognition.PracticeDistance);
            }
        }
        if (!recognition.Waiting) { device.Target = null; device.CursorOrigin = null; device.Practice = null; }
    }
    private nint Message(nint hwnd, int message, nint wParam, nint lParam, ref bool handled)
    {
        if (disposed) return 0;
        if (message == 0x00fe) {
            if (wParam == 2) {
                if (devices.Remove(lParam, out var removed)) removed?.Practice?.Finish("cancelled");
            }
            else if (registered) Open(lParam);
            Cancel(); Publish(); return 0;
        }
        if (message != 0x00ff || !registered || configuration?.Enabled != true) return 0;
        if (unchecked((int)((uint)GetMessageTime() - configuredSince)) < 0) return 0;
        uint length = 0; var header = (uint)(8 + 2 * IntPtr.Size);
        if (GetRawInputData(lParam, 0x10000003, null, ref length, header) == uint.MaxValue || length < header + 8) return 0;
        var bytes = new byte[length];
        if (GetRawInputData(lParam, 0x10000003, bytes, ref length, header) != length || BinaryPrimitives.ReadUInt32LittleEndian(bytes) != 2) return 0;
        var handle = IntPtr.Size == 8 ? new nint(BitConverter.ToInt64(bytes, 8)) : new nint(BitConverter.ToInt32(bytes, 8));
        var device = Open(handle);
        if (device == null) return 0;
        if (!TouchpadInputLease.Accepts(configuration.WindowsGeneration)) { Cancel(); return 0; }
        try {
            var size = BinaryPrimitives.ReadUInt32LittleEndian(bytes.AsSpan((int)header));
            var count = BinaryPrimitives.ReadUInt32LittleEndian(bytes.AsSpan((int)header + 4));
            if (size == 0 || (ulong)size * count != (ulong)length - header - 8) throw new InvalidDataException("Invalid Raw HID packet length.");
            for (var i = 0u; i < count; i++) {
                var report = bytes.AsSpan(checked((int)(header + 8 + i * size)), checked((int)size)).ToArray();
                var frame = device.Descriptor.Read(report);
                if (frame == null) continue;
                if (error != null) { error = null; Publish(); }
                ProcessFrame(device, frame);
            }
        } catch (Exception failure) {
            CancelDevice(device);
            PublishIndicator();
            error = failure.Message; Publish();
        }
        // Leave default Raw Input cleanup to HwndSource/DefWindowProc.
        return 0;
    }
    public void Dispose()
    {
        if (disposed) return;
        Configure(null); disposed = true; devices.Clear(); window.RemoveHook(Message); window.Dispose();
    }
    [StructLayout(LayoutKind.Sequential)] private readonly record struct RawDevice(ushort Page, ushort Usage, uint Flags, nint Target);
    [StructLayout(LayoutKind.Sequential)] private struct DeviceList { internal nint Handle; internal uint Type; }
    [StructLayout(LayoutKind.Sequential)] private struct Rect { internal int Left, Top, Right, Bottom; }
    [StructLayout(LayoutKind.Sequential)] private struct MonitorInfo { internal int Size; internal Rect Bounds, Work; internal uint Flags; }
    [DllImport("user32.dll")] private static extern bool GetCursorPos(out TouchpadPoint point);
    [DllImport("user32.dll")] private static extern bool GetWindowRect(nint window, out Rect rect);
    [DllImport("user32.dll")] private static extern nint MonitorFromPoint(TouchpadPoint point, uint flags);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern bool GetMonitorInfo(nint monitor, ref MonitorInfo info);
    [DllImport("user32.dll", SetLastError = true)] private static extern bool RegisterRawInputDevices(RawDevice[] devices, uint count, uint size);
    [DllImport("user32.dll", SetLastError = true)] private static extern uint GetRawInputDeviceList([Out] DeviceList[]? devices, ref uint count, uint size);
    [DllImport("user32.dll", SetLastError = true)] private static extern uint GetRawInputData(nint handle, uint command, [Out] byte[]? data, ref uint size, uint headerSize);
    [DllImport("user32.dll")] private static extern nint GetForegroundWindow();
    [DllImport("user32.dll")] private static extern int GetMessageTime();
}
