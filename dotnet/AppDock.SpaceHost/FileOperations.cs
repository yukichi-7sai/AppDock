using System.Runtime.InteropServices;

namespace AppDock.SpaceHost;

internal static class FileOperations
{
    internal sealed record Result(int hresult, bool aborted, IReadOnlyList<ItemResult> items);
    internal sealed record ItemResult(string kind, string? source, string? destination, bool directory, int hresult, bool completed);

    internal static Result Run(string kind, IReadOnlyList<string> files, string? destination, string? name,
        bool permanent, bool cancelBefore, nint owner, System.Runtime.InteropServices.ComTypes.IDataObject? transfer = null, Func<bool>? cancellation = null)
    {
        if (kind == "move" && destination is not null)
        {
            var effective = files.Where(file => !SameParent(file, destination)).ToArray();
            if (effective.Length == 0) return new Result(0, cancelBefore || cancellation?.Invoke() == true, []);
            // A live FileList can contain both no-op and real moves. Queue only
            // the real items; its original DataObject is still used for feedback.
            if (effective.Length != files.Count) { files = effective; transfer = null; }
        }
        var operation = (IFileOperation)Activator.CreateInstance(Type.GetTypeFromCLSID(new Guid("3AD05575-8857-4850-9277-11B85BDB8E09"))!)!;
        var retained = new List<object>();
        var results = new List<ItemResult>();
        var sink = new Progress(results, cancelBefore, cancellation);
        var pointer = Marshal.GetComInterfaceForObject(sink, typeof(IFileOperationProgressSink));
        uint cookie = 0;
        IShellItem Item(string path) { var item = Shell.Item(path); retained.Add(item); return item; }
        try
        {
            uint flags = 0x20000000 | 0x200 | 0x4000; // Undo, no mkdir confirmation, warn before permanent deletion.
            if (kind == "delete")
            {
                if (permanent) flags &= ~0x20000000u;
                else flags |= 0x80000; // FOFX_RECYCLEONDELETE; no silent permanent fallback.
            }
            if (kind == "copy" && files.All(file => string.Equals(Path.GetDirectoryName(file), destination, StringComparison.OrdinalIgnoreCase)))
                flags |= 0x8 | 0x200000; // Explorer's duplicate-in-place behavior, preserving extensions.
            if (kind == "rename" && files.Count > 1) flags |= 0x8 | 0x200000;
            operation.SetOperationFlags(flags);
            operation.SetOwnerWindow(owner);
            operation.Advise(pointer, out cookie);
            var target = destination is null ? null : Item(destination);
            if (transfer is not null)
            {
                if (kind == "move") operation.MoveItems(transfer, target!);
                else if (kind == "copy") operation.CopyItems(transfer, target!);
                else throw new ArgumentException("Unsupported transfer operation");
            }
            else if (kind == "new-folder") operation.NewItem(target!, 0x10, name!, null, 0);
            else if (kind == "rename" && files.Count > 1)
            {
                var pidls = new List<nint>();
                try
                {
                    foreach (var file in files) { Shell.SHParseDisplayName(file, 0, out var pidl, 0, out _); pidls.Add(pidl); }
                    Shell.SHCreateShellItemArrayFromIDLists((uint)pidls.Count, pidls.ToArray(), out var array);
                    retained.Add(array);
                    operation.RenameItems(array, name!);
                }
                finally { foreach (var pidl in pidls) Marshal.FreeCoTaskMem(pidl); }
            }
            else foreach (var file in files)
            {
                var item = Item(file);
                switch (kind)
                {
                    case "copy": operation.CopyItem(item, target!, null, 0); break;
                    case "move": operation.MoveItem(item, target!, null, 0); break;
                    case "rename": operation.RenameItem(item, name!, 0); break;
                    case "delete": operation.DeleteItem(item, 0); break;
                    default: throw new ArgumentException("Unknown file operation");
                }
            }
            var hr = operation.PerformOperations();
            operation.GetAnyOperationsAborted(out var aborted);
            for (var index = 0; index < results.Count; index++)
            {
                var item = results[index];
                if (item.source is null || !item.completed) continue;
                if (item.kind == "delete" || (item.directory && (item.kind is "move" or "rename") &&
                    !string.Equals(item.source, item.destination, StringComparison.OrdinalIgnoreCase)))
                    results[index] = item with { completed = Absent(item.source) };
            }
            return new Result(hr, aborted || sink.Cancelled, results);
        }
        finally
        {
            if (cookie != 0) operation.Unadvise(cookie);
            foreach (var item in retained) Marshal.ReleaseComObject(item);
            Marshal.Release(pointer);
            Marshal.ReleaseComObject(operation);
            GC.KeepAlive(sink);
        }
    }

    internal static bool SameParent(string file, string directory) =>
        string.Equals(Path.GetDirectoryName(Shell.RegularPath(file))?.TrimEnd('\\'),
            Shell.RegularPath(directory).TrimEnd('\\'), StringComparison.OrdinalIgnoreCase);

    internal static bool Absent(string path)
    {
        try { File.GetAttributes(path); return false; }
        catch (FileNotFoundException) { return true; }
        catch (DirectoryNotFoundException) { return true; }
        catch (IOException) { return false; }
        catch (UnauthorizedAccessException) { return false; }
    }

    // Callback pointers are borrowed. Acquire/release only the temporary RCW used
    // to read them, keeping queued items and the operation's own references intact.
    private static string? PathOf(nint pointer)
    {
        if (pointer == 0) return null;
        var item = (IShellItem)Marshal.GetObjectForIUnknown(pointer);
        try
        {
            item.GetDisplayName(0x80058000, out var value); // SIGDN_FILESYSPATH
            try { return Marshal.PtrToStringUni(value) is { } path ? Shell.RegularPath(path) : null; }
            finally { Marshal.FreeCoTaskMem(value); }
        }
        catch (COMException) { return null; }
        finally { Marshal.ReleaseComObject(item); }
    }

    [ComVisible(true), ClassInterface(ClassInterfaceType.None)]
    public sealed class Progress : IFileOperationProgressSink
    {
        private readonly List<ItemResult> results;
        private readonly bool cancel;
        private readonly Func<bool>? cancellation;
        private readonly Dictionary<string, bool> directories = new(StringComparer.OrdinalIgnoreCase);
        internal Progress(List<ItemResult> results, bool cancel, Func<bool>? cancellation) { this.results = results; this.cancel = cancel; this.cancellation = cancellation; }
        internal bool Cancelled { get; private set; }
        private int Cancellation
        {
            get
            {
                if (!cancel && cancellation?.Invoke() != true) return 0;
                Cancelled = true;
                return unchecked((int)0x800704C7);
            }
        }
        private int Before(nint item)
        {
            var source = PathOf(item);
            if (source is not null) directories[source] = Directory.Exists(source);
            return Cancellation;
        }
        private int After(string kind, nint original, int hr, nint created)
        {
            var source = PathOf(original);
            var destination = PathOf(created);
            var directory = (source is not null && directories.GetValueOrDefault(source)) ||
                (destination is not null && Directory.Exists(destination));
            // A queued request or an informational success without a new item is
            // not proof of a completed copy/move/rename.
            var completed = hr >= 0 && (kind == "delete" || destination is not null);
            results.Add(new ItemResult(kind, source, destination, directory, hr, completed));
            return 0;
        }
        public int StartOperations() => 0;
        public int FinishOperations(int result) => 0;
        public int PreRenameItem(uint flags, nint item, string name) => Before(item);
        public int PostRenameItem(uint flags, nint item, string name, int result, nint created) => After("rename", item, result, created);
        public int PreMoveItem(uint flags, nint item, nint folder, string? name) => Before(item);
        public int PostMoveItem(uint flags, nint item, nint folder, string? name, int result, nint created) => After("move", item, result, created);
        public int PreCopyItem(uint flags, nint item, nint folder, string? name) => Before(item);
        public int PostCopyItem(uint flags, nint item, nint folder, string? name, int result, nint created) => After("copy", item, result, created);
        public int PreDeleteItem(uint flags, nint item) => Before(item);
        public int PostDeleteItem(uint flags, nint item, int result, nint created) => After("delete", item, result, created);
        public int PreNewItem(uint flags, nint folder, string name) => Cancellation;
        public int PostNewItem(uint flags, nint folder, string name, string? template, uint attributes, int result, nint created) => After("new-folder", 0, result, created);
        public int UpdateProgress(uint total, uint completed) => Cancellation;
        public int ResetTimer() => 0;
        public int PauseTimer() => 0;
        public int ResumeTimer() => 0;
    }
}

[ComVisible(true), Guid("04B0F1A7-9490-44BC-96E1-4296A31252E2"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IFileOperationProgressSink
{
    [PreserveSig] int StartOperations();
    [PreserveSig] int FinishOperations(int result);
    [PreserveSig] int PreRenameItem(uint flags, nint item, [MarshalAs(UnmanagedType.LPWStr)] string name);
    [PreserveSig] int PostRenameItem(uint flags, nint item, [MarshalAs(UnmanagedType.LPWStr)] string name, int result, nint created);
    [PreserveSig] int PreMoveItem(uint flags, nint item, nint folder, [MarshalAs(UnmanagedType.LPWStr)] string? name);
    [PreserveSig] int PostMoveItem(uint flags, nint item, nint folder, [MarshalAs(UnmanagedType.LPWStr)] string? name, int result, nint created);
    [PreserveSig] int PreCopyItem(uint flags, nint item, nint folder, [MarshalAs(UnmanagedType.LPWStr)] string? name);
    [PreserveSig] int PostCopyItem(uint flags, nint item, nint folder, [MarshalAs(UnmanagedType.LPWStr)] string? name, int result, nint created);
    [PreserveSig] int PreDeleteItem(uint flags, nint item);
    [PreserveSig] int PostDeleteItem(uint flags, nint item, int result, nint created);
    [PreserveSig] int PreNewItem(uint flags, nint folder, [MarshalAs(UnmanagedType.LPWStr)] string name);
    [PreserveSig] int PostNewItem(uint flags, nint folder, [MarshalAs(UnmanagedType.LPWStr)] string name, [MarshalAs(UnmanagedType.LPWStr)] string? template, uint attributes, int result, nint created);
    [PreserveSig] int UpdateProgress(uint total, uint completed);
    [PreserveSig] int ResetTimer();
    [PreserveSig] int PauseTimer();
    [PreserveSig] int ResumeTimer();
}
