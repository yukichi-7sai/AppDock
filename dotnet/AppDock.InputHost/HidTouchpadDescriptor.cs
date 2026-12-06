using System.Buffers.Binary;
using System.ComponentModel;
using System.IO;
using System.Runtime.InteropServices;

namespace AppDock.InputHost;

internal sealed record HidTouchpadField(ushort Index, byte Report, ushort Page, ushort Usage, ushort Finger, bool Button,
    int LogicalMin = 0, int LogicalMax = 0, int PhysicalMin = 0, int PhysicalMax = 0, uint Units = 0, uint Exponent = 0, ushort Bits = 0)
{
    internal double Millimeters(uint raw)
    {
        var number = LogicalMin < 0 && Bits is > 0 and <= 32 ? (int)(raw << (32 - Bits)) >> (32 - Bits) : (long)raw;
        if (LogicalMax <= LogicalMin || PhysicalMax <= PhysicalMin || number < LogicalMin || number > LogicalMax)
            throw new InvalidDataException("Invalid HID coordinate range.");
        var exponent = (int)(Exponent & 15); if (exponent >= 8) exponent -= 16;
        var unit = Units & 15;
        if ((Units >> 4) != 1 || unit is not (1 or 3)) throw new InvalidDataException("Unsupported HID coordinate unit.");
        return (PhysicalMin + (number - LogicalMin) * (double)(PhysicalMax - PhysicalMin) / (LogicalMax - LogicalMin)) *
            Math.Pow(10, exponent) * (unit == 1 ? 10 : 25.4);
    }
}

/// <summary>Descriptor-index decoding and hybrid assembly, isolated for fixture tests.</summary>
internal sealed class HidTouchpadDescriptor
{
    private readonly byte[] preparsed;
    private readonly HidTouchpadField[] fields;
    private readonly int reportLength;
    private readonly HidData[] data;
    private readonly List<TouchpadContact> pending = new();
    private int expected;
    private uint scan, lastScan;
    private bool completed;
    private bool? pendingButton;
    internal bool? IntegratedButton { get; private set; }
    internal HidTouchpadDescriptor(byte[] preparsed, HidTouchpadField[] fields, int reportLength, int dataCount)
    { this.preparsed = preparsed; this.fields = fields; this.reportLength = reportLength; data = new HidData[dataCount]; }
    private static ushort U16(byte[] b, int offset) => BinaryPrimitives.ReadUInt16LittleEndian(b.AsSpan(offset));
    private static uint U32(byte[] b, int offset) => BinaryPrimitives.ReadUInt32LittleEndian(b.AsSpan(offset));
    private static int I32(byte[] b, int offset) => BinaryPrimitives.ReadInt32LittleEndian(b.AsSpan(offset));
    internal static HidTouchpadDescriptor? Open(nint device)
    {
        uint infoSize = 32;
        var info = new byte[infoSize]; BitConverter.GetBytes(infoSize).CopyTo(info, 0);
        if (GetRawInputDeviceInfo(device, 0x2000000b, info, ref infoSize) == uint.MaxValue) return null;
        if (U32(info, 4) != 2 || U16(info, 20) != 0x0d || U16(info, 22) != 5) return null;
        uint length = 0;
        if (GetRawInputDeviceInfo(device, 0x20000005, null, ref length) == uint.MaxValue) throw new Win32Exception(Marshal.GetLastWin32Error());
        var preparsed = new byte[length];
        if (GetRawInputDeviceInfo(device, 0x20000005, preparsed, ref length) == uint.MaxValue) throw new Win32Exception(Marshal.GetLastWin32Error());
        var caps = new byte[64]; Check(HidP_GetCaps(preparsed, caps));
        if (U16(caps, 0) != 5 || U16(caps, 2) != 0x0d) return null;
        var nodeSize = IntPtr.Size == 8 ? 24 : 20;
        uint nodesCount = U16(caps, 44); var nodes = new byte[nodesCount * nodeSize];
        Check(HidP_GetLinkCollectionNodes(nodes, ref nodesCount, preparsed));
        ushort Finger(ushort link) {
            var seen = new HashSet<ushort>();
            while (link != 0 && link < nodesCount && seen.Add(link)) {
                var at = link * nodeSize;
                if (U16(nodes, at) == 0x22 && U16(nodes, at + 2) == 0x0d) return link;
                link = U16(nodes, at + 4);
            }
            return 0;
        }
        var fields = new List<HidTouchpadField>();
        foreach (var button in new[] { false, true }) {
            ushort count = U16(caps, button ? 46 : 48); var buffer = new byte[count * 72];
            if (count == 0) continue;
            Check(button ? HidP_GetButtonCaps(0, buffer, ref count, preparsed) : HidP_GetValueCaps(0, buffer, ref count, preparsed));
            for (var c = 0; c < count; c++) {
                var at = c * 72;
                if (buffer[at + 3] != 0) continue;
                var range = buffer[at + 12] != 0; var first = U16(buffer, at + 56);
                var last = range ? U16(buffer, at + 58) : first; var index = U16(buffer, at + 68);
                if (last < first || range && U16(buffer, at + 70) - index != last - first) throw new InvalidDataException("Unsupported HID usage range.");
                for (var usage = (int)first; usage <= last; usage++) fields.Add(new(
                    checked((ushort)(index + usage - first)), buffer[at + 2], U16(buffer, at), (ushort)usage, Finger(U16(buffer, at + 6)), button,
                    button ? 0 : I32(buffer, at + 40), button ? 0 : I32(buffer, at + 44), button ? 0 : I32(buffer, at + 48), button ? 0 : I32(buffer, at + 52),
                    button ? 0 : U32(buffer, at + 36), button ? 0 : U32(buffer, at + 32), button ? (ushort)1 : U16(buffer, at + 18)));
            }
        }
        var contactReports = fields.Where(f => f.Finger != 0).Select(f => f.Report).ToHashSet();
        var useful = fields.Where(field => field.Finger != 0 || field.Page == 0x0d && field.Usage is 0x54 or 0x56 ||
            field.Finger == 0 && field.Button && field.Page == 9 && field.Usage == 1 && contactReports.Contains(field.Report)).ToArray();
        if (!useful.Any(f => f.Finger != 0)) throw new InvalidDataException("Touchpad contact descriptor is missing.");
        foreach (var report in useful.GroupBy(f => f.Report)) {
            if (!report.Any(f => f.Finger == 0 && f.Usage == 0x54) || !report.Any(f => f.Finger == 0 && f.Usage == 0x56))
                throw new InvalidDataException("Touchpad count/scan descriptor is missing.");
            foreach (var finger in report.Where(f => f.Finger != 0).GroupBy(f => f.Finger))
                foreach (var required in new[] { (0x0d, 0x51), (0x0d, 0x42), (0x0d, 0x47), (1, 0x30), (1, 0x31) }) {
                    var field = finger.SingleOrDefault(f => f.Page == required.Item1 && f.Usage == required.Item2)
                        ?? throw new InvalidDataException("Touchpad contact field is missing or ambiguous.");
                    if (field.Page == 1) field.Millimeters((uint)field.LogicalMin);
                }
        }
        var maxData = HidP_MaxDataListLength(0, preparsed);
        if (maxData == 0) throw new InvalidDataException("Touchpad data index list is empty.");
        return new(preparsed, useful, U16(caps, 4), checked((int)maxData));
    }
    internal void ResetFrame() { pending.Clear(); expected = 0; completed = false; pendingButton = IntegratedButton = null; }
    internal TouchpadContact[]? Read(byte[] report)
    {
        if (report.Length != reportLength) throw new InvalidDataException("Unexpected touchpad report length.");
        if (!fields.Any(f => f.Report == report[0])) return null;
        uint count = (uint)data.Length; Check(HidP_GetData(0, data, ref count, preparsed, report, (uint)report.Length));
        return Decode(report[0], data.Take((int)count).ToDictionary(row => row.Index, row => row.Value));
    }
    internal TouchpadContact[]? Decode(byte report, IReadOnlyDictionary<ushort, uint> values)
    {
        var active = fields.Where(f => f.Report == report).ToArray();
        uint Value(HidTouchpadField field) => values.TryGetValue(field.Index, out var value) ? value : field.Button ? 0u : throw new InvalidDataException("Missing HID value.");
        var contactCount = checked((int)Value(active.Single(f => f.Finger == 0 && f.Page == 0x0d && f.Usage == 0x54)));
        var scanTime = Value(active.Single(f => f.Finger == 0 && f.Page == 0x0d && f.Usage == 0x56));
        if (expected != 0 && (scanTime != scan || contactCount != 0)) { ResetFrame(); throw new InvalidDataException("Incomplete hybrid touchpad frame."); }
        if (expected == 0) {
            if (completed && scanTime == lastScan) return null;
            var buttons = active.Where(f => f.Finger == 0 && f.Button && f.Page == 9 && f.Usage == 1).ToArray();
            pendingButton = buttons.Length == 1 ? Value(buttons[0]) != 0 : null;
            scan = scanTime; expected = contactCount;
            if (expected == 0) {
                if (active.Any(f => f.Finger != 0 && f.Page == 0x0d && f.Usage == 0x42 && Value(f) != 0))
                    throw new InvalidDataException("Orphan hybrid continuation is not a release.");
                completed = true; lastScan = scan; IntegratedButton = pendingButton; return [];
            }
        }
        var slots = active.Where(f => f.Finger != 0).GroupBy(f => f.Finger).ToArray();
        foreach (var slot in slots.Take(expected - pending.Count)) {
            HidTouchpadField Field(ushort page, ushort usage) => slot.Single(f => f.Page == page && f.Usage == usage);
            var x = Field(1, 0x30); var y = Field(1, 0x31);
            pending.Add(new(checked((int)Value(Field(0x0d, 0x51))), x.Millimeters(Value(x)), y.Millimeters(Value(y)),
                Value(Field(0x0d, 0x42)) != 0, Value(Field(0x0d, 0x47)) != 0));
        }
        if (pending.Count != expected) return null;
        var frame = pending.ToArray(); pending.Clear(); expected = 0; completed = true; lastScan = scan;
        if (frame.Select(p => p.Id).Distinct().Count() != frame.Length) throw new InvalidDataException("Duplicate touchpad contact ID.");
        IntegratedButton = pendingButton;
        return frame;
    }
    private static void Check(int status) { if (status != 0x110000) throw new InvalidDataException("HID parser status: 0x" + status.ToString("X8")); }
    [StructLayout(LayoutKind.Sequential)] private struct HidData { internal ushort Index, Reserved; internal uint Value; }
    [DllImport("user32.dll", EntryPoint = "GetRawInputDeviceInfoW", SetLastError = true)] private static extern uint GetRawInputDeviceInfo(nint device, uint command, [Out] byte[]? data, ref uint size);
    [DllImport("hid.dll")] private static extern int HidP_GetCaps(byte[] preparsed, [Out] byte[] caps);
    [DllImport("hid.dll")] private static extern int HidP_GetValueCaps(int type, [Out] byte[] caps, ref ushort length, byte[] preparsed);
    [DllImport("hid.dll")] private static extern int HidP_GetButtonCaps(int type, [Out] byte[] caps, ref ushort length, byte[] preparsed);
    [DllImport("hid.dll")] private static extern int HidP_GetLinkCollectionNodes([Out] byte[] nodes, ref uint count, byte[] preparsed);
    [DllImport("hid.dll")] private static extern uint HidP_MaxDataListLength(int type, byte[] preparsed);
    [DllImport("hid.dll")] private static extern int HidP_GetData(int type, [Out] HidData[] data, ref uint count, byte[] preparsed, byte[] report, uint length);
}
