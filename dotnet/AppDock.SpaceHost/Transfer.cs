using System.Runtime.InteropServices;
using System.Runtime.InteropServices.ComTypes;
using System.Text;
using ComData = System.Runtime.InteropServices.ComTypes.IDataObject;

namespace AppDock.SpaceHost;

internal static class Transfer
{
    internal sealed record Completion(string format, uint value, bool accepted, int hresult = 0);
    internal sealed record TransferResult(bool accepted, bool completed, FileOperations.Result? result, IReadOnlyList<Completion> notifications);
    internal static readonly Guid DataId = new("0000010e-0000-0000-C000-000000000046");
    internal static readonly Guid DropId = new("00000122-0000-0000-C000-000000000046");
    [DllImport("ole32.dll", PreserveSig = false)] internal static extern void OleSetClipboard(ComData data);
    [DllImport("ole32.dll", PreserveSig = false)] internal static extern void OleGetClipboard(out ComData data);
    [DllImport("ole32.dll")] internal static extern int OleIsCurrentClipboard(ComData data);
    [DllImport("ole32.dll", PreserveSig = false)] internal static extern void OleFlushClipboard();
    [DllImport("ole32.dll")] internal static extern void ReleaseStgMedium(ref STGMEDIUM medium);
    [DllImport("ole32.dll", PreserveSig = false)] internal static extern void RegisterDragDrop(nint window, IDropTarget target);
    [DllImport("ole32.dll", PreserveSig = false)] internal static extern void RevokeDragDrop(nint window);
    [DllImport("shell32.dll")] internal static extern int SHDoDragDrop(nint owner, ComData data, IDropSource source, uint allowed, out uint effect);
    [DllImport("ole32.dll", EntryPoint = "DoDragDrop")] private static extern int NativeDoDragDrop(nint data, nint source, uint allowed, out uint effect);
    [DllImport("ole32.dll")] private static extern int CoDisconnectObject([MarshalAs(UnmanagedType.IUnknown)] object value, uint reserved);
    internal static void ReleaseDragSource(ComData data)
    {
        // Transfers are synchronous. Once OLE returns, an Explorer window may
        // still cache a proxy to our Shell data object. Disconnect that finished
        // source before releasing it so the proxy cannot retain our STA lifetime.
        // Incoming/clipboard objects have a different owner/lifetime.
        try { Marshal.ThrowExceptionForHR(CoDisconnectObject(data, 0)); }
        finally { Marshal.ReleaseComObject(data); }
    }
    internal static int DoDragDrop(ComData data, IDropSource source, uint allowed, out uint effect, Action<object>? report = null)
    {
        var dataPointer = Marshal.GetComInterfaceForObject(data, typeof(ComData));
        report?.Invoke(new { stage = "drag-data-marshalled" });
        try
        {
            var sourcePointer = Marshal.GetComInterfaceForObject(source, typeof(IDropSource));
            report?.Invoke(new { stage = "drag-source-marshalled" });
            try { return NativeDoDragDrop(dataPointer, sourcePointer, allowed, out effect); }
            finally { Marshal.Release(sourcePointer); }
        }
        finally { Marshal.Release(dataPointer); }
    }
    [DllImport("shell32.dll")] private static extern nint ILFindLastID(nint pidl);
    [DllImport("shell32.dll", CharSet = CharSet.Unicode)] private static extern uint DragQueryFile(nint drop, uint index, StringBuilder? value, uint length);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern uint RegisterClipboardFormat(string name);
    [DllImport("user32.dll")] internal static extern short GetAsyncKeyState(int key);
    [DllImport("user32.dll")] internal static extern bool GetCursorPos(out PointL point);
    [DllImport("user32.dll")] internal static extern bool ShowWindow(nint window, int command);
    [DllImport("user32.dll")] internal static extern bool SetForegroundWindow(nint window);
    [DllImport("user32.dll")] internal static extern nint GetForegroundWindow();
    [DllImport("kernel32.dll", SetLastError = true)] private static extern nint GlobalAlloc(uint flags, nuint bytes);
    [DllImport("kernel32.dll", SetLastError = true)] private static extern nint GlobalLock(nint memory);
    [DllImport("kernel32.dll", SetLastError = true)] private static extern bool GlobalUnlock(nint memory);
    [DllImport("kernel32.dll", SetLastError = true)] private static extern nint GlobalFree(nint memory);
    [DllImport("kernel32.dll", SetLastError = true)] private static extern nuint GlobalSize(nint memory);
    internal static FORMATETC Format(short id) => new() { cfFormat = id, dwAspect = DVASPECT.DVASPECT_CONTENT, lindex = -1, tymed = TYMED.TYMED_HGLOBAL };
    internal static short PreferredFormat => unchecked((short)RegisterClipboardFormat("Preferred DropEffect"));

    internal static ComData Source(IReadOnlyList<string> paths, nint owner, uint preferred)
    {
        if (paths.Count == 0) throw new ArgumentException("No files selected");
        var parent = Path.GetDirectoryName(paths[0]);
        if (string.IsNullOrEmpty(parent)) throw new ArgumentException("A source selection cannot include a volume root");
        if (paths.Any(p => !string.Equals(Path.GetDirectoryName(p), parent, StringComparison.OrdinalIgnoreCase)))
            throw new ArgumentException("A source selection must belong to one folder");
        var folder = Shell.Folder(parent);
        var absolute = new List<nint>();
        try
        {
            foreach (var path in paths) { Shell.SHParseDisplayName(path, 0, out var pidl, 0, out _); absolute.Add(pidl); }
            folder.GetUIObjectOf(owner, (uint)paths.Count, absolute.Select(ILFindLastID).ToArray(), DataId, 0, out var result);
            var data = (ComData)result;
            try
            {
                if (preferred != 0) SetEffect(data, preferred);
                Synchronous(data);
                return data;
            }
            catch { Marshal.ReleaseComObject(data); throw; }
        }
        finally { absolute.ForEach(Marshal.FreeCoTaskMem); Marshal.ReleaseComObject(folder); }
    }

    internal static void Synchronous(ComData data)
    {
        // The helper is asynchronous to Electron; the Shell transaction must finish
        // before this live source is released or a completion result is reported.
        if (data is IDataObjectAsyncCapability asynchronous) asynchronous.SetAsyncMode(false);
    }

    private static void SetEffect(ComData data, uint value, string formatName = "Preferred DropEffect")
    {
        var memory = GlobalAlloc(2, 4);
        if (memory == 0) throw new OutOfMemoryException();
        try
        {
            var address = GlobalLock(memory);
            if (address == 0) throw new System.ComponentModel.Win32Exception();
            try { Marshal.WriteInt32(address, unchecked((int)value)); }
            finally { GlobalUnlock(memory); }
            var format = Format(unchecked((short)RegisterClipboardFormat(formatName)));
            var medium = new STGMEDIUM { tymed = TYMED.TYMED_HGLOBAL, unionmember = memory };
            data.SetData(ref format, ref medium, true);
            memory = 0;
        }
        finally { if (memory != 0) GlobalFree(memory); }
    }

    internal static string[] Files(ComData data)
    {
        var format = Format(15); // CF_HDROP is predefined, not a registered format.
        if (data.QueryGetData(ref format) != 0) return [];
        data.GetData(ref format, out var medium);
        try
        {
            var count = DragQueryFile(medium.unionmember, uint.MaxValue, null, 0);
            var files = new List<string>();
            for (uint index = 0; index < count; index++)
            {
                var length = DragQueryFile(medium.unionmember, index, null, 0);
                var value = new StringBuilder(checked((int)length + 1));
                DragQueryFile(medium.unionmember, index, value, (uint)value.Capacity);
                files.Add(Shell.RegularPath(value.ToString()));
            }
            return files.ToArray();
        }
        finally { ReleaseStgMedium(ref medium); }
    }

    internal static uint Preferred(ComData data)
    {
        var format = Format(PreferredFormat);
        if (data.QueryGetData(ref format) != 0) return 1;
        data.GetData(ref format, out var medium);
        try
        {
            if (GlobalSize(medium.unionmember) < 4) return 1;
            var address = GlobalLock(medium.unionmember);
            if (address == 0) return 1;
            try { return unchecked((uint)Marshal.ReadInt32(address)); }
            finally { GlobalUnlock(medium.unionmember); }
        }
        finally { ReleaseStgMedium(ref medium); }
    }

    internal static IDropTarget Destination(string directory, nint owner)
    {
        var folder = Shell.Folder(directory);
        try { folder.CreateViewObject(owner, DropId, out var result); return (IDropTarget)result; }
        finally { Marshal.ReleaseComObject(folder); }
    }

    internal static object Paste(string directory, nint owner, Func<string[], bool> accept)
    {
        OleGetClipboard(out var data);
        try
        {
        var files = Files(data);
        if (files.Length == 0 || !accept(files)) return new { accepted = false };
        Synchronous(data);
        var keys = (Preferred(data) & 2) != 0 ? 4u : 8u; // Shift / Control
        var target = Destination(directory, owner);
        try
        {
            GetCursorPos(out var point);
            uint effect = 3;
            Marshal.ThrowExceptionForHR(target.DragEnter(data, keys | 1, point, ref effect));
            if (effect == 0) { target.DragLeave(); return new { accepted = false }; }
            var hr = target.Drop(data, keys, point, ref effect);
            Marshal.ThrowExceptionForHR(hr);
            return new { accepted = true, effect, hresult = hr, files };
        }
        finally { Marshal.ReleaseComObject(target); }
        }
        finally { Marshal.ReleaseComObject(data); }
    }

    internal static TransferResult PasteWithResults(string directory, nint owner, Func<string[], bool> accept, bool cancelBefore, Func<bool>? cancellation = null, Func<string[], bool>? moveAllowed = null)
    {
        OleGetClipboard(out var data);
        try
        {
            var files = Files(data);
            if (files.Length == 0 || !accept(files)) return new TransferResult(false, false, null, []);
            var move = (Preferred(data) & 2) != 0;
            if (move && moveAllowed?.Invoke(files) == false) return new TransferResult(false, false, null, []);
            Synchronous(data);
            return TransferWithResults(data, files, directory, owner, move ? 2u : 1u, cancelBefore, cancellation);
        }
        finally { Marshal.ReleaseComObject(data); }
    }

    internal static TransferResult TransferWithResults(ComData data, string[] files, string directory, nint owner, uint effect, bool cancelBefore = false, Func<bool>? cancellation = null)
    {
        var kind = effect == 2 ? "move" : "copy";
        var result = FileOperations.Run(kind, files, directory, null, false, cancelBefore, owner, data, cancellation);
        var completed = result.hresult >= 0 && !result.aborted && files.All(file => result.items.Any(item =>
            item.kind == kind && item.completed && string.Equals(item.source, file, StringComparison.OrdinalIgnoreCase)));
        // IFileOperation moves the originals itself. Never request a second,
        // source-owned delete, including after partial success or cancellation.
        // A MOVE Paste Succeeded makes the filesystem source perform another
        // delete and clears Windows Undo even after Performed NONE. Only the
        // logical result is MOVE when IFileOperation already moved the originals.
        var notifications = new List<Completion>();
        foreach (var (format, value) in new[] {
            ("Performed DropEffect", effect == 2 ? 0u : completed ? 1u : 0u),
            ("Logical Performed DropEffect", completed ? effect : 0u),
            ("Paste Succeeded", effect == 2 ? 0u : completed ? 1u : 0u) })
        {
            try { SetEffect(data, value, format); notifications.Add(new Completion(format, value, true)); }
            catch (COMException error) { notifications.Add(new Completion(format, value, false, error.HResult)); }
        }
        return new TransferResult(true, completed, result, notifications);
    }
}

[StructLayout(LayoutKind.Sequential)]
public struct PointL { public int X, Y; }

[ComVisible(true), Guid("00000121-0000-0000-C000-000000000046"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IDropSource
{
    [PreserveSig] int QueryContinueDrag([MarshalAs(UnmanagedType.Bool)] bool escape, uint keys);
    [PreserveSig] int GiveFeedback(uint effect);
}

[ComVisible(true), ClassInterface(ClassInterfaceType.None)]
public sealed class DropSource(uint button, Action<object> report, bool cancelImmediately = false, Func<bool>? cancellation = null) : IDropSource
{
    private uint? previousKeys;
    private uint? previousEffect;
    public int QueryContinueDrag(bool escape, uint keys)
    {
        if (previousKeys != keys || escape) { previousKeys = keys; report(new { stage = "drag-continue", keys, escape }); }
        return escape || cancelImmediately || cancellation?.Invoke() == true ? 0x40101 : (keys & button) == 0 ? 0x40100 : 0;
    }
    public int GiveFeedback(uint effect)
    {
        if (previousEffect != effect) { previousEffect = effect; report(new { stage = "drag-feedback", effect }); }
        return 0x40102;
    }
}

[ComVisible(true), Guid("00000122-0000-0000-C000-000000000046"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IDropTarget
{
    [PreserveSig] int DragEnter(ComData data, uint keys, PointL point, ref uint effect);
    [PreserveSig] int DragOver(uint keys, PointL point, ref uint effect);
    [PreserveSig] int DragLeave();
    [PreserveSig] int Drop(ComData data, uint keys, PointL point, ref uint effect);
}

[ComImport, Guid("3D8B0590-F691-11D2-8EA9-006097DF5BD4"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
internal interface IDataObjectAsyncCapability
{
    void SetAsyncMode([MarshalAs(UnmanagedType.Bool)] bool asynchronous);
    void GetAsyncMode([MarshalAs(UnmanagedType.Bool)] out bool asynchronous);
    void StartOperation(nint context);
    void InOperation([MarshalAs(UnmanagedType.Bool)] out bool active);
    void EndOperation(int result, nint context, uint effect);
}
