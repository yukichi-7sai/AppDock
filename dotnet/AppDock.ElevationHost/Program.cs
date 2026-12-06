using System.Collections.Concurrent;
using System.Diagnostics;
using System.IO.Pipes;
using System.Runtime.InteropServices;
using System.Security.Principal;
using System.Security.AccessControl;
using System.Text;
using System.Text.Json;
using Microsoft.Win32.SafeHandles;

namespace AppDock.ElevationHost;

// The task runs the broker elevated; ordinary child proxies preserve the host's stdio protocol.
internal static class Program
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);
    private static readonly string Self = Environment.ProcessPath!;
    private static readonly string NativeRoot = Path.GetFullPath(Path.Combine(AppContext.BaseDirectory, ".."));
    private static readonly string Resources = Path.GetFullPath(Path.Combine(NativeRoot, ".."));
    private static string HostExe = Path.GetFullPath(Path.Combine(Resources, "..", "AppDock.at365.exe"));
    private sealed record Request(string Kind, string? Folder = null, string? Language = null);
    private sealed record Frame(string Stream, string? Data = null, int? Code = null);

    public static async Task<int> Main(string[] args)
    {
        try {
            if (args.Length == 6 && args[0] == "--contained-node")
                return await ContainedNode(args);
            if (args.Length == 2 && args[0] == "--inspect-launch") {
                var request = JsonSerializer.Deserialize<LaunchInspection.Request>(Convert.FromBase64String(args[1]), Json) ?? throw new InvalidDataException();
                await Console.Out.WriteLineAsync(JsonSerializer.Serialize(LaunchInspection.Read(request), Json));
                return 0;
            }
            if (args.Length == 2 && args[0] is "--start-operations" or "--start-and-watch-operations") {
                var request = JsonSerializer.Deserialize<LaunchInspection.OperationsRequest>(Convert.FromBase64String(args[1]), Json) ?? throw new InvalidDataException();
                var watch = args[0] == "--start-and-watch-operations";
                if (watch && !VerifyParent(Environment.ProcessId, request.OwnerPid)) throw new UnauthorizedAccessException();
                LaunchInspection.StartOperations(request, Self);
                if (!watch) return 0;
                await Console.Out.WriteLineAsync("{\"started\":true}");
                await Console.Out.FlushAsync();
                return await Proxy(request.OwnerPid, request.PipeName, new Request("watch"));
            }
            if (args.Length == 5 && args[0] == "--broker") {
                await Broker(int.Parse(args[1]), args[2], args[3], args[4]);
                return 0;
            }
            if (args.Length == 4 && args[0] == "--proxy")
                return await Proxy(int.Parse(args[1]), args[2], JsonSerializer.Deserialize<Request>(Convert.FromBase64String(args[3]), Json) ?? throw new InvalidDataException());
            return 2;
        } catch (Exception error) {
            NativeDiagnostics.Write("elevation.worker", error);
            return 1;
        }
    }

    // Ordinary provider workers own their entire descendant tree without elevation.
    // Joining this job before spawning closes the spawn/assign race for stdio servers.
    private static async Task<int> ContainedNode(string[] args)
    {
        var info = new ProcessStartInfo {
            FileName = Path.GetFullPath(args[1]), UseShellExecute = false, CreateNoWindow = true,
            RedirectStandardInput = true, RedirectStandardOutput = true, RedirectStandardError = true,
            WorkingDirectory = Environment.CurrentDirectory,
        };
        foreach (var argument in new[] { Path.GetFullPath(args[2]), Path.GetFullPath(args[3]), "--appdock-translations=" + args[4], "--appdock-language=" + args[5] })
            info.ArgumentList.Add(argument);
        info.Environment["ELECTRON_RUN_AS_NODE"] = "1";
        return await ContainedProcess(info);
    }

    private static async Task<int> ContainedProcess(ProcessStartInfo info)
    {
        var job = Native.CreateJobObject(0, null);
        if (job.IsInvalid) throw NativeDiagnostics.WithWin32(Marshal.GetLastPInvokeError(), new InvalidOperationException());
        var limits = new Native.JobLimits { Basic = new Native.BasicLimits { Flags = 0x2000 } };
        NativeDiagnostics.CheckWin32(
            Native.SetInformationJobObject(job, 9, ref limits, (uint)Marshal.SizeOf<Native.JobLimits>()) &&
            Native.AssignProcessToJobObject(job, Process.GetCurrentProcess().Handle), () => new InvalidOperationException());
        using var child = Process.Start(info) ?? throw new InvalidOperationException();
        using var stdout = Console.OpenStandardOutput();
        using var stderr = Console.OpenStandardError();
        var input = Console.OpenStandardInput().CopyToAsync(child.StandardInput.BaseStream);
        var output = child.StandardOutput.BaseStream.CopyToAsync(stdout);
        var error = child.StandardError.BaseStream.CopyToAsync(stderr);
        var exit = child.WaitForExitAsync();
        await Task.WhenAny(input, exit);
        if (!child.HasExited) child.Kill(entireProcessTree: true);
        await exit;
        KillContainedDescendants(job);
        await Task.WhenAll(output, error);
        GC.KeepAlive(job);
        return child.ExitCode;
    }

    private static void KillContainedDescendants(SafeFileHandle job)
    {
        var capacity = 32;
        while (true) {
            var buffer = Marshal.AllocHGlobal(8 + capacity * IntPtr.Size);
            try {
                if (!Native.QueryInformationJobObject(job, 3, buffer, (uint)(8 + capacity * IntPtr.Size), out _)) {
                    var code = Marshal.GetLastPInvokeError();
                    if (code == 234) { capacity *= 2; continue; }
                    throw NativeDiagnostics.WithWin32(code, new InvalidOperationException());
                }
                var count = Marshal.ReadInt32(buffer, 4);
                var found = false;
                for (var i = 0; i < count; i++) {
                    var id = (int)Marshal.ReadIntPtr(buffer, 8 + i * IntPtr.Size);
                    if (id == Environment.ProcessId) continue;
                    found = true;
                    try {
                        using var process = Process.GetProcessById(id);
                        // Check the opened process handle, so PID reuse cannot target an unrelated process.
                        if (Native.IsProcessInJob(process.Handle, job, out var contained) && contained) {
                            process.Kill(); process.WaitForExit();
                        }
                    } catch (ArgumentException) { } catch (InvalidOperationException) { }
                }
                if (!found) return;
            } finally { Marshal.FreeHGlobal(buffer); }
        }
    }

    private static async Task Broker(int ownerId, string name, string profile, string expectedHost)
    {
        if (!IsAdministrator() || !SamePath(Path.GetDirectoryName(expectedHost)!, Path.Combine(Resources, "..")) ||
            !string.Equals(Path.GetExtension(expectedHost), ".exe", StringComparison.OrdinalIgnoreCase) ||
            !name.StartsWith($"appdock-operations-{ownerId}-", StringComparison.Ordinal))
            throw new UnauthorizedAccessException();
        HostExe = Path.GetFullPath(expectedHost);
        using var owner = Process.GetProcessById(ownerId);
        ValidateProcess(ownerId, HostExe, false);
        if (owner.SessionId != Process.GetCurrentProcess().SessionId) throw new UnauthorizedAccessException();
        var root = Path.GetFullPath(Path.Combine(profile, "extensions"));
        using var lifetime = new CancellationTokenSource();
        _ = owner.WaitForExitAsync().ContinueWith(_ => lifetime.Cancel(), TaskScheduler.Default);
        // Closing the broker process also closes this job and releases every descendant.
        var job = Native.CreateJobObject(0, null);
        if (job.IsInvalid) throw NativeDiagnostics.WithWin32(Marshal.GetLastPInvokeError(), new InvalidOperationException());
        var limits = new Native.JobLimits { Basic = new Native.BasicLimits { Flags = 0x2000 } };
        NativeDiagnostics.CheckWin32(
            Native.SetInformationJobObject(job, 9, ref limits, (uint)Marshal.SizeOf<Native.JobLimits>()) &&
            Native.AssignProcessToJobObject(job, Process.GetCurrentProcess().Handle), () => new InvalidOperationException());
        var connections = new ConcurrentDictionary<Guid, Task>();
        try {
            while (!lifetime.IsCancellationRequested) {
                var pipe = CreatePipe(name);
                try { await pipe.WaitForConnectionAsync(lifetime.Token); }
                catch { pipe.Dispose(); throw; }
                var id = Guid.NewGuid();
                var task = Serve(pipe, ownerId, root, lifetime);
                connections[id] = task;
                _ = task.ContinueWith(completed => { connections.TryRemove(id, out _); }, TaskScheduler.Default);
            }
        } catch (OperationCanceledException) { }
        finally {
            lifetime.Cancel();
            await Task.WhenAll(connections.Values);
            // Do not dispose the job before returning: the job contains this process too.
            GC.KeepAlive(job);
        }
    }

    private static NamedPipeServerStream CreatePipe(string name)
    {
        // CurrentUserOnly uses the token owner (Administrators for an elevated token).
        // Use the account SID explicitly so its ordinary proxy can connect across UAC.
        var user = WindowsIdentity.GetCurrent().User!;
        var security = new PipeSecurity();
        security.SetAccessRuleProtection(true, false);
        security.SetOwner(user);
        security.AddAccessRule(new PipeAccessRule(new SecurityIdentifier(WellKnownSidType.NetworkSid, null), PipeAccessRights.FullControl, AccessControlType.Deny));
        security.AddAccessRule(new PipeAccessRule(user, PipeAccessRights.FullControl, AccessControlType.Allow));
        return NamedPipeServerStreamAcl.Create(name, PipeDirection.InOut, NamedPipeServerStream.MaxAllowedServerInstances,
            PipeTransmissionMode.Byte, PipeOptions.Asynchronous, 65536, 65536, security);
    }

    private static async Task Serve(NamedPipeServerStream pipe, int ownerId, string root, CancellationTokenSource lifetime)
    {
        using (pipe) {
            Process? child = null;
            var stage = "client-identity";
            var readySent = false;
            try {
                NativeDiagnostics.CheckWin32(Native.GetNamedPipeClientProcessId(pipe.SafePipeHandle, out var client),
                    () => new UnauthorizedAccessException());
                ValidateProcess((int)client, Self, false);
                stage = "client-parent";
                if (!VerifyParent((int)client, ownerId)) throw new UnauthorizedAccessException();
                using var reader = new StreamReader(pipe, Encoding.UTF8, false, 65536, true);
                using var writer = new StreamWriter(pipe, new UTF8Encoding(false), 65536, true) { AutoFlush = true };
                var requestLine = await reader.ReadLineAsync(lifetime.Token) ?? throw new InvalidDataException();
                var request = JsonSerializer.Deserialize<Request>(requestLine, Json) ?? throw new InvalidDataException();
                stage = "request";
                if (request.Kind is "watch" or "stop") {
                    await writer.WriteLineAsync(JsonSerializer.Serialize(new { ready = true, elevated = true, processId = Environment.ProcessId }, Json).AsMemory(), lifetime.Token);
                    readySent = true;
                    if (request.Kind == "stop") lifetime.Cancel();
                    else await reader.ReadLineAsync(lifetime.Token);
                    return;
                }
                var start = BuildStart(request, root);
                child = Process.Start(start) ?? throw new InvalidOperationException();
                await writer.WriteLineAsync(JsonSerializer.Serialize(new { ready = true, elevated = true, processId = child.Id }, Json).AsMemory(), lifetime.Token);
                readySent = true;
                using var active = CancellationTokenSource.CreateLinkedTokenSource(lifetime.Token);
                using var gate = new SemaphoreSlim(1);
                async Task Write(Frame frame) {
                    await gate.WaitAsync(active.Token);
                    try { await writer.WriteLineAsync(JsonSerializer.Serialize(frame, Json).AsMemory(), active.Token); }
                    finally { gate.Release(); }
                }
                async Task Output(Stream source, string kind) {
                    var buffer = new byte[65536];
                    while (true) {
                        var count = await source.ReadAsync(buffer, active.Token);
                        if (count == 0) return;
                        await Write(new Frame(kind, Convert.ToBase64String(buffer, 0, count)));
                    }
                }
                var stdout = Output(child.StandardOutput.BaseStream, "stdout");
                var stderr = Output(child.StandardError.BaseStream, "stderr");
                var input = Task.Run(async () => {
                    while (await reader.ReadLineAsync(active.Token) is string line) {
                        var frame = JsonSerializer.Deserialize<Frame>(line, Json) ?? throw new InvalidDataException();
                        if (frame.Stream != "stdin" || frame.Data is null) throw new InvalidDataException();
                        await child.StandardInput.BaseStream.WriteAsync(Convert.FromBase64String(frame.Data), active.Token);
                        await child.StandardInput.BaseStream.FlushAsync(active.Token);
                    }
                });
                var exited = child.WaitForExitAsync(active.Token);
                try {
                    var finished = await Task.WhenAny(input, exited, stdout, stderr);
                    if (finished == input || finished.IsFaulted) return;
                    if (finished != exited) {
                        finished = await Task.WhenAny(input, exited);
                        if (finished == input) return;
                    }
                    await exited;
                    await Task.WhenAll(stdout, stderr);
                    await Write(new Frame("exit", Code: child.ExitCode));
                } finally {
                    active.Cancel();
                    if (!child.HasExited) child.Kill(true);
                    await child.WaitForExitAsync();
                    try { await Task.WhenAll(input, stdout, stderr); } catch { }
                }
            } catch (Exception error) {
                if (readySent) {
                    NativeDiagnostics.Write("elevation.serve", error);
                    return;
                }
                // Fixed diagnostic fields only; never echo paths or caller data.
                try {
                    var bytes = Encoding.UTF8.GetBytes(JsonSerializer.Serialize(new { ready = false, stage, error = error.GetType().Name, code = error.HResult, diagnostic = NativeDiagnostics.Capture(error) }, Json) + "\n");
                    await pipe.WriteAsync(bytes, lifetime.Token);
                } catch { }
            }
            finally {
                if (child is not null) {
                    try { if (!child.HasExited) child.Kill(true); } catch (InvalidOperationException) { }
                    child.Dispose();
                }
            }
        }
    }

    private static ProcessStartInfo BuildStart(Request request, string root)
    {
        string executable;
        var arguments = new List<string>();
        string directory;
        var node = false;
        if (request.Kind is "input" or "input-send") {
            executable = Path.Combine(NativeRoot, "input", "AppDock.InputHost.exe");
            directory = NativeRoot;
            if (request.Kind == "input-send") arguments.Add("--send-only");
        } else if (request.Kind == "applet" && request.Folder is not null) {
            directory = Contained(root, request.Folder);
            using var document = JsonDocument.Parse(File.ReadAllText(Contained(directory, Path.Combine(directory, "extension.json"))));
            var manifest = document.RootElement;
            if (!manifest.TryGetProperty("requestAdministrator", out var requested) || requested.ValueKind != JsonValueKind.True)
                throw new UnauthorizedAccessException();
            var entryName = manifest.GetProperty("entry").GetString();
            if (string.IsNullOrWhiteSpace(entryName)) throw new UnauthorizedAccessException();
            var entry = Contained(directory, Path.Combine(directory, entryName));
            if (!File.Exists(entry)) throw new UnauthorizedAccessException();
            switch (manifest.GetProperty("runtime").GetString()) {
                case "dotnet":
                    var typeName = manifest.GetProperty("type").GetString();
                    if (string.IsNullOrWhiteSpace(typeName)) throw new UnauthorizedAccessException();
                    executable = Path.Combine(NativeRoot, "AppDock.ExtensionHost.exe");
                    arguments.Add(entry); arguments.Add(typeName); break;
                case "native": executable = entry; break;
                case "node":
                    if (manifest.TryGetProperty("capabilities", out var capabilities) && capabilities.EnumerateArray().Any(c => c.GetString() == "providers")) {
                        executable = Self;
                        arguments.AddRange(new[] { "--contained-node", HostExe,
                            Path.Combine(Resources,"app.asar","out","main","main","node-worker.js"),entry,
                            Path.Combine(Resources,"..","translations"), request.Language ?? "ja" });
                        break;
                    }
                    node = true; executable = HostExe;
                    arguments.Add(Path.Combine(Resources, "app.asar", "out", "main", "main", "node-worker.js"));
                    arguments.Add(entry);
                    arguments.Add("--appdock-translations=" + Path.Combine(Resources, "..", "translations"));
                    arguments.Add("--appdock-language=" + (request.Language ?? "ja"));
                    break;
                default: throw new UnauthorizedAccessException();
            }
        } else throw new UnauthorizedAccessException();
        var start = new ProcessStartInfo(executable) {
            WorkingDirectory = directory, UseShellExecute = false, CreateNoWindow = true,
            RedirectStandardInput = true, RedirectStandardOutput = true, RedirectStandardError = true
        };
        foreach (var argument in arguments) start.ArgumentList.Add(argument);
        if (node) start.Environment["ELECTRON_RUN_AS_NODE"] = "1";
        else start.Environment.Remove("ELECTRON_RUN_AS_NODE");
        return start;
    }

    private static bool VolumeMount(string directory)
    {
        if (!Directory.Exists(directory)) return false;
        var volume = new StringBuilder(64);
        return Native.GetVolumeNameForVolumeMountPointW(directory.TrimEnd(Path.DirectorySeparatorChar) + Path.DirectorySeparatorChar, volume, 64);
    }

    private static string Contained(string root, string candidate)
    {
        root = Path.GetFullPath(root).TrimEnd(Path.DirectorySeparatorChar);
        candidate = Path.GetFullPath(candidate);
        if (!candidate.StartsWith(root + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase)) throw new UnauthorizedAccessException();
        // Reject links at every component, including ancestors above the extension root
        // (except registered Windows volume mount points strictly above root).
        for (var cursor = candidate; !string.IsNullOrEmpty(cursor); cursor = Path.GetDirectoryName(cursor)) {
            if ((File.GetAttributes(cursor) & FileAttributes.ReparsePoint) != 0) {
                var strictlyAboveRoot = !SamePath(cursor, root) &&
                    !cursor.StartsWith(root + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase);
                if (strictlyAboveRoot && VolumeMount(cursor)) continue;
                throw new UnauthorizedAccessException();
            }
        }
        return candidate;
    }

    private static async Task<int> Proxy(int ownerId, string name, Request request)
    {
        if (!VerifyParent(Environment.ProcessId, ownerId)) throw new UnauthorizedAccessException();
        using var pipe = new NamedPipeClientStream(".", name, PipeDirection.InOut, PipeOptions.Asynchronous);
        // Bound only the startup handshake, not running operations or generated data.
        await pipe.ConnectAsync(15000);
        NativeDiagnostics.CheckWin32(Native.GetNamedPipeServerProcessId(pipe.SafePipeHandle, out var server),
            () => new UnauthorizedAccessException());
        ValidateProcess((int)server, Self, true);
        using var reader = new StreamReader(pipe, Encoding.UTF8, false, 65536, true);
        using var writer = new StreamWriter(pipe, new UTF8Encoding(false), 65536, true) { AutoFlush = true };
        await writer.WriteLineAsync(JsonSerializer.Serialize(request, Json));
        var hello = await reader.ReadLineAsync() ?? throw new IOException();
        using var ready = JsonDocument.Parse(hello);
        if (!ready.RootElement.GetProperty("ready").GetBoolean()) {
            var error = new IOException();
            if (ready.RootElement.TryGetProperty("diagnostic", out var diagnostic))
                error.Data["diagnostic"] = diagnostic.Clone();
            error.Data["stage"] = ready.RootElement.GetProperty("stage").GetString() + ":" + ready.RootElement.GetProperty("error").GetString();
            throw error;
        }
        if (request.Kind is "watch" or "stop") {
            await Console.Out.WriteLineAsync(hello);
            await Console.Out.FlushAsync();
            if (request.Kind == "watch") await reader.ReadLineAsync();
            return 0;
        }
        using var lifetime = new CancellationTokenSource();
        using var stdout = Console.OpenStandardOutput();
        using var stderr = Console.OpenStandardError();
        var input = Task.Run(async () => {
            using var stdin = Console.OpenStandardInput();
            var buffer = new byte[65536];
            while (true) {
                var count = await stdin.ReadAsync(buffer, lifetime.Token);
                if (count == 0) { pipe.Dispose(); return; }
                await writer.WriteLineAsync(JsonSerializer.Serialize(new Frame("stdin", Convert.ToBase64String(buffer, 0, count)), Json));
            }
        });
        _ = input.ContinueWith(t => { if (t.IsFaulted) pipe.Dispose(); }, TaskScheduler.Default);
        try {
            while (await reader.ReadLineAsync() is string line) {
                var frame = JsonSerializer.Deserialize<Frame>(line, Json) ?? throw new InvalidDataException();
                if (frame.Stream == "exit") return frame.Code ?? 1;
                var stream = frame.Stream switch { "stdout" => stdout, "stderr" => stderr, _ => throw new InvalidDataException() };
                await stream.WriteAsync(Convert.FromBase64String(frame.Data ?? throw new InvalidDataException()));
                await stream.FlushAsync();
            }
            return 1;
        } finally { lifetime.Cancel(); }
    }

    private static bool SamePath(string a, string b) => string.Equals(Path.GetFullPath(a), Path.GetFullPath(b), StringComparison.OrdinalIgnoreCase);
    private static bool IsAdministrator() => new WindowsPrincipal(WindowsIdentity.GetCurrent()).IsInRole(WindowsBuiltInRole.Administrator);
    private static void ValidateProcess(int pid, string expected, bool elevated)
    {
        using var process = Native.OpenProcess(0x1000, false, pid);
        var path = new StringBuilder(32768); var size = path.Capacity;
        NativeDiagnostics.CheckWin32(!process.IsInvalid && Native.QueryFullProcessImageName(process, 0, path, ref size),
            () => new UnauthorizedAccessException() { Data = { ["stage"] = "process-path" } });
        if (!SamePath(path.ToString(), expected))
            throw new UnauthorizedAccessException() { Data = { ["stage"] = "process-path" } };
        NativeDiagnostics.CheckWin32(Native.OpenProcessToken(process, 8, out var token),
            () => new UnauthorizedAccessException() { Data = { ["stage"] = "process-token" } });
        using (token) {
            // Query the token directly. WindowsIdentity/IsInRole duplicate it, which a
            // normal proxy must not be allowed to do with an administrator's token.
            Native.GetTokenInformation(token, 1, 0, 0, out var length);
            if (length <= 0) throw NativeDiagnostics.WithWin32(Marshal.GetLastPInvokeError(), new UnauthorizedAccessException());
            var information = Marshal.AllocHGlobal(length);
            try {
                NativeDiagnostics.CheckWin32(Native.GetTokenInformation(token, 1, information, length, out _),
                    () => new UnauthorizedAccessException() { Data = { ["stage"] = "process-user" } });
                if (new SecurityIdentifier(Marshal.ReadIntPtr(information)) != WindowsIdentity.GetCurrent().User)
                    throw new UnauthorizedAccessException() { Data = { ["stage"] = "process-user" } };
                // TokenElevation requires the exact DWORD buffer size (larger buffers
                // are rejected with ERROR_BAD_LENGTH on Windows).
                NativeDiagnostics.CheckWin32(Native.GetTokenInformation(token, 20, information, sizeof(int), out _),
                    () => new UnauthorizedAccessException() { Data = { ["stage"] = "process-elevation" } });
                if (elevated && Marshal.ReadInt32(information) == 0)
                    throw new UnauthorizedAccessException() { Data = { ["stage"] = "process-elevation" } };
            } finally { Marshal.FreeHGlobal(information); }
        }
    }
    private static bool VerifyParent(int childPid, int expectedParentPid)
    {
        if (childPid <= 0 || expectedParentPid <= 0 || Parent(childPid) != expectedParentPid) return false;
        using var child = Native.OpenProcess(0x1000, false, childPid);
        using var parent = Native.OpenProcess(0x1000, false, expectedParentPid);
        if (child.IsInvalid || parent.IsInvalid) return false;
        if (!Native.GetProcessTimes(child, out var childCreated, out _, out _, out _) ||
            !Native.GetProcessTimes(parent, out var parentCreated, out var parentExited, out _, out _))
            return false;
        // Reject recycled PIDs: the parent must have started no later than the child and still be running.
        return parentExited == 0 && parentCreated <= childCreated;
    }
    private static int Parent(int id)
    {
        using var snapshot = Native.CreateToolhelp32Snapshot(2, 0);
        if (snapshot.IsInvalid) return 0;
        var entry = new Native.ProcessEntry { Size = (uint)Marshal.SizeOf<Native.ProcessEntry>(), Exe = "" };
        if (Native.Process32First(snapshot, ref entry)) do { if (entry.Id == id) return (int)entry.Parent; } while (Native.Process32Next(snapshot, ref entry));
        return 0;
    }
    private static class Native
    {
        [DllImport("kernel32.dll", SetLastError = true)] internal static extern bool QueryInformationJobObject(SafeFileHandle job, int info, nint data, uint length, out uint returned);
        [DllImport("kernel32.dll", SetLastError = true)] internal static extern bool IsProcessInJob(nint process, SafeFileHandle job, out bool contained);
        [DllImport("kernel32.dll", SetLastError = true)] internal static extern SafeFileHandle OpenProcess(uint rights, bool inherit, int id);
        [DllImport("kernel32.dll", SetLastError = true)] internal static extern bool GetProcessTimes(SafeFileHandle process, out long creation, out long exit, out long kernel, out long user);
        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] internal static extern bool QueryFullProcessImageName(SafeFileHandle process, int flags, StringBuilder path, ref int size);
        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] [return: MarshalAs(UnmanagedType.Bool)] internal static extern bool GetVolumeNameForVolumeMountPointW(string mountPoint, StringBuilder volumeName, uint length);
        [DllImport("advapi32.dll", SetLastError = true)] internal static extern bool OpenProcessToken(SafeFileHandle process, uint rights, out SafeAccessTokenHandle token);
        [DllImport("advapi32.dll", SetLastError = true)] internal static extern bool GetTokenInformation(SafeAccessTokenHandle token, int kind, nint information, int length, out int required);
        [DllImport("kernel32.dll", SetLastError = true)] internal static extern bool GetNamedPipeClientProcessId(SafePipeHandle pipe, out uint process);
        [DllImport("kernel32.dll", SetLastError = true)] internal static extern bool GetNamedPipeServerProcessId(SafePipeHandle pipe, out uint process);
        [DllImport("kernel32.dll", SetLastError = true)] internal static extern SafeFileHandle CreateToolhelp32Snapshot(uint flags, uint id);
        [DllImport("kernel32.dll", EntryPoint = "Process32FirstW", CharSet = CharSet.Unicode, SetLastError = true)] internal static extern bool Process32First(SafeFileHandle snapshot, ref ProcessEntry entry);
        [DllImport("kernel32.dll", EntryPoint = "Process32NextW", CharSet = CharSet.Unicode, SetLastError = true)] internal static extern bool Process32Next(SafeFileHandle snapshot, ref ProcessEntry entry);
        [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] internal struct ProcessEntry { public uint Size, Usage, Id; public nuint Heap; public uint Module, Threads, Parent; public int Priority; public uint Flags; [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 260)] public string Exe; }
        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] internal static extern SafeFileHandle CreateJobObject(nint security, string? name);
        [DllImport("kernel32.dll", SetLastError = true)] internal static extern bool SetInformationJobObject(SafeFileHandle job, int info, ref JobLimits limits, uint length);
        [DllImport("kernel32.dll", SetLastError = true)] internal static extern bool AssignProcessToJobObject(SafeFileHandle job, nint process);
        [StructLayout(LayoutKind.Sequential)] internal struct BasicLimits { public long ProcessTime, JobTime; public uint Flags; public nuint Minimum, Maximum; public uint Active; public nuint Affinity; public uint Priority, Scheduling; }
        [StructLayout(LayoutKind.Sequential)] internal struct JobLimits { public BasicLimits Basic; public ulong ReadOps, WriteOps, OtherOps, ReadBytes, WriteBytes, OtherBytes; public nuint ProcessMemory, JobMemory, PeakProcessMemory, PeakJobMemory; }
    }
}
