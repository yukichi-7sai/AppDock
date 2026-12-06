using System.ComponentModel;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;
using Microsoft.Win32.SafeHandles;

internal static partial class Program
{
    private static void WaitForUpdateProcesses(List<Process> processes, Stopwatch deadline,
        UpdateProgressWindow? progress, string executable, string baseDirectory, string failureKey)
    {
        var exited = Task.WhenAll(processes.Select(process => process.WaitForExitAsync()));
        try
        {
            // Keep the existing shared 60-second exit observation period.
            exited.WaitAsync(TimeSpan.FromMilliseconds(Math.Max(1, 60000 - deadline.ElapsedMilliseconds)))
                .GetAwaiter().GetResult();
            return;
        }
        catch (TimeoutException) { }

        if (progress is null) throw NativeMessages.Error(failureKey, text => new IOException(text));
        switch (progress.ConfirmForceExit(exited))
        {
            case UpdateExitDecision.Exited: exited.GetAwaiter().GetResult(); return;
            case UpdateExitDecision.Cancel: throw NativeMessages.Error(failureKey, text => new IOException(text));
        }
        progress.Phase("forcingExit");
        ForceUpdateProcesses(processes, executable, baseDirectory);
        exited.GetAwaiter().GetResult();
    }

    private static string? ProcessImagePath(Process process)
    {
        var buffer = new StringBuilder(1024);
        for (;;)
        {
            var length = (uint)buffer.Capacity;
            if (QueryFullProcessImageName(process.SafeHandle, 0, buffer, ref length))
                return buffer.ToString(0, (int)length);
            if (Marshal.GetLastWin32Error() == 122 && buffer.Capacity < 32768)
            {
                buffer.EnsureCapacity(buffer.Capacity * 2);
                continue;
            }
            break;
        }
        return process.MainModule?.FileName;
    }

    private static bool InUpdateProcessScope(Process process, string executable, string baseDirectory)
    {
        var file = ProcessImagePath(process);
        return file is not null && string.Equals(Path.GetExtension(file), ".exe", StringComparison.OrdinalIgnoreCase) &&
            (Same(file, executable) || Within(Path.Combine(baseDirectory, "resources"), file) ||
                Within(Path.Combine(baseDirectory, "extensions"), file));
    }

    // Retain process handles throughout approval and termination. Never kill by executable
    // name, use a recursive tree kill, or include applications launched outside AppDock.
    private static void ForceUpdateProcesses(List<Process> processes, string executable, string baseDirectory)
    {
        var owned = new Dictionary<int, Process>();
        var children = new List<Process>();
        try
        {
            foreach (var process in processes)
            {
                if (process.HasExited) continue;
                try
                {
                    if (process.Id == Environment.ProcessId || !InUpdateProcessScope(process, executable, baseDirectory))
                        throw NativeMessages.Error("native.updater.forceExitScope", text => new IOException(text));
                    owned.TryAdd(process.Id, process);
                }
                catch (Win32Exception) when (process.HasExited) { }
                catch (InvalidOperationException) when (process.HasExited) { }
            }
            var parents = ProcessParents();
            bool added;
            do
            {
                added = false;
                foreach (var entry in parents)
                {
                    if (owned.ContainsKey(entry.Key) || !owned.TryGetValue(entry.Value, out var parent) || parent.HasExited) continue;
                    Process? child = null;
                    try
                    {
                        child = Process.GetProcessById(entry.Key);
                        _ = child.Handle;
                        if (child.HasExited || child.StartTime < parent.StartTime ||
                            !InUpdateProcessScope(child, executable, baseDirectory)) continue;
                        owned.Add(child.Id, child);
                        children.Add(child);
                        child = null;
                        added = true;
                    }
                    catch (ArgumentException) { }
                    catch (InvalidOperationException) { }
                    catch (Win32Exception) { }
                    finally { child?.Dispose(); }
                }
            } while (added);

            // Validate every original target before terminating any of them. Children are
            // terminated first, including a Space helper stuck in Shell cleanup.
            foreach (var process in children.AsEnumerable().Reverse().Concat(processes).DistinctBy(process => process.Id))
            {
                if (process.HasExited) continue;
                try { process.Kill(); }
                catch (InvalidOperationException) when (process.HasExited) { }
                catch (Win32Exception) when (process.HasExited) { }
            }
            Task.WhenAll(owned.Values.Select(process => process.WaitForExitAsync())).GetAwaiter().GetResult();
        }
        catch (Exception error) when (error is Win32Exception or NotSupportedException)
        {
            throw NativeMessages.Error("native.updater.forceExitFailed", text => new IOException(text, error));
        }
        finally { foreach (var child in children) child.Dispose(); }
    }

    private static Dictionary<int, int> ProcessParents()
    {
        using var snapshot = CreateToolhelp32Snapshot(2, 0);
        if (snapshot.IsInvalid) throw new Win32Exception();
        var entry = new ProcessEntry { Size = (uint)Marshal.SizeOf<ProcessEntry>(), Executable = "" };
        var result = new Dictionary<int, int>();
        if (!Process32First(snapshot, ref entry)) throw new Win32Exception();
        do { if (entry.ProcessId <= int.MaxValue && entry.ParentProcessId <= int.MaxValue) result[(int)entry.ProcessId] = (int)entry.ParentProcessId; }
        while (Process32Next(snapshot, ref entry));
        if (Marshal.GetLastWin32Error() != 18) throw new Win32Exception(); // ERROR_NO_MORE_FILES
        return result;
    }

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    private struct ProcessEntry
    {
        public uint Size, Usage, ProcessId;
        public nuint DefaultHeapId;
        public uint ModuleId, Threads, ParentProcessId;
        public int BasePriority;
        public uint Flags;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 260)] public string Executable;
    }
    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern SafeFileHandle CreateToolhelp32Snapshot(uint flags, uint processId);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool Process32First(SafeFileHandle snapshot, ref ProcessEntry entry);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool Process32Next(SafeFileHandle snapshot, ref ProcessEntry entry);
    [DllImport("kernel32.dll", EntryPoint = "QueryFullProcessImageNameW", CharSet = CharSet.Unicode, SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool QueryFullProcessImageName(SafeProcessHandle process, uint flags, StringBuilder name, ref uint length);
}
