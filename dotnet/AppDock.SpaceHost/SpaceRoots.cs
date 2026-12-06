using System.ComponentModel;
using System.Text.Json;

namespace AppDock.SpaceHost;

internal sealed record SpaceLocation(string rootId, string key, string rootGeneration)
{
    internal static SpaceLocation Read(JsonElement value) => new(value.GetProperty("rootId").GetString()!, value.GetProperty("key").GetString()!, value.GetProperty("rootGeneration").GetString()!);
}

// Updated only through inherited host pipes. Root handles are opened lazily so an
// unavailable network registration cannot delay unrelated roots or helper startup.
internal sealed class SpaceRoots(SpaceRoot standard)
{
    internal const string StandardId = "@space";
    private sealed record Registration(string Id, string Path, string Generation, string Access, string State, bool Enabled, string? Canonical);
    private Dictionary<string, Registration> registrations = new(StringComparer.Ordinal);
    private readonly Dictionary<string, (string Generation, SpaceRoot Root)> resolved = new(StringComparer.Ordinal);
    private string[] protectedPaths = [];
    internal long Version { get; private set; }
    internal SpaceRoot Standard => standard;

    internal bool Configure(JsonElement value)
    {
        var version = value.GetProperty("version").GetInt64();
        if (version < Version) throw new InvalidOperationException("STALE");
        if (version == Version) return false;
        var next = new Dictionary<string, Registration>(StringComparer.Ordinal);
        foreach (var row in value.GetProperty("roots").EnumerateArray())
        {
            var id = row.GetProperty("id").GetString()!;
            var path = row.GetProperty("path").GetString()!;
            if (!System.IO.Path.IsPathFullyQualified(path) || (id != StandardId && !System.Text.RegularExpressions.Regex.IsMatch(id, "^[a-z0-9][a-z0-9-]*$"))) throw new ArgumentException("INVALID_PATH");
            var access = row.GetProperty("access").GetString()!;
            if (access is not ("read-only" or "read-write")) throw new ArgumentException("INVALID_OPERATION");
            var registration = new Registration(id, System.IO.Path.GetFullPath(path), row.GetProperty("generation").GetString()!, access,
                row.GetProperty("state").GetString()!, row.GetProperty("enabled").GetBoolean(), row.TryGetProperty("canonical", out var canonical) && canonical.ValueKind == JsonValueKind.String ? canonical.GetString() : null);
            if (!next.TryAdd(id, registration)) throw new ArgumentException("INVALID_OPERATION");
        }
        if (!next.TryGetValue(StandardId, out var local) || !Same(local.Path, standard.Path)) throw new ArgumentException("INVALID_PATH");
        next[StandardId] = local with { Canonical = standard.Actual };
        var paths = value.GetProperty("protectedPaths").EnumerateArray().Select(item => item.GetString()!).ToArray();
        if (paths.Any(path => !System.IO.Path.IsPathFullyQualified(path))) throw new ArgumentException("INVALID_PATH");
        foreach (var id in resolved.Keys.ToArray()) if (!next.TryGetValue(id, out var entry) || resolved[id].Generation != entry.Generation) resolved.Remove(id);
        registrations = next; protectedPaths = paths; Version = version;
        return true;
    }
    private static bool Same(string a, string b) => string.Equals(a.TrimEnd('\\', '/'), b.TrimEnd('\\', '/'), StringComparison.OrdinalIgnoreCase);
    private static bool Overlap(string a, string b) => SpaceRoot.Within(a, b) || SpaceRoot.Within(b, a);
    internal bool Writable(SpaceLocation location) => registrations.TryGetValue(location.rootId, out var root) && root.Enabled && root.Generation == location.rootGeneration && root.State == "ready" && root.Access == "read-write";
    internal string Resolve(SpaceLocation location, bool follow = true, bool protectRoot = false, bool write = false)
    {
        if (!registrations.TryGetValue(location.rootId, out var registration) || !registration.Enabled || registration.Generation != location.rootGeneration) throw new InvalidOperationException("STALE");
        if (registration.State != "ready") throw new InvalidOperationException("DISCONNECTED");
        if (write && registration.Access != "read-write") throw new InvalidOperationException("READ_ONLY");
        if (!resolved.TryGetValue(registration.Id, out var cached))
        {
            var root = registration.Id == StandardId ? standard : new SpaceRoot(registration.Path);
            if (registration.Canonical is { } expected && !Same(expected, root.Actual)) throw new InvalidOperationException("BOUNDARY");
            foreach (var other in registrations.Values.Where(other => other.Id != registration.Id && (registration.Id != StandardId || other.State == "ready")))
                if (Overlap(root.Path, other.Path) || (other.Canonical is { } canonical && Overlap(root.Actual, canonical)) ||
                    (resolved.TryGetValue(other.Id, out var peer) && Overlap(root.Actual, peer.Root.Actual))) throw new InvalidOperationException("BOUNDARY");
            foreach (var path in protectedPaths)
                if (!(registration.Id == StandardId && Same(path, standard.Path)) && (Overlap(root.Path, path) || Overlap(root.Actual, path))) throw new InvalidOperationException("BOUNDARY");
            cached = (registration.Generation, root); resolved[registration.Id] = cached;
        }
        return cached.Root.Resolve(location.key, follow, protectRoot);
    }
    private static bool BlocksTransfer(Registration registration, string root, string source, bool move)
    {
        root = Path.TrimEndingDirectorySeparator(Shell.RegularPath(root));
        // Moving a root or one of its parents changes the registered location, even in edit mode.
        if (move && SpaceRoot.Within(source, root)) return true;
        return SpaceRoot.Within(root, source) &&
            (registration.State != "ready" || (move && registration.Access != "read-write"));
    }

    internal bool CanTransfer(string[] files, bool move)
    {
        if (files.Length == 0) return false;
        foreach (var file in files)
        {
            if (!Path.IsPathFullyQualified(file)) return false;
            string source, actual;
            try
            {
                var full = Path.TrimEndingDirectorySeparator(Path.GetFullPath(file));
                if (move && Path.GetDirectoryName(full) is null) return false;
                source = Shell.RegularPath(full);
                // Resolve parent aliases, but moving a link manipulates the link itself.
                actual = SpaceRoot.Final(full, followLastLink: false);
            }
            catch (Exception error) when (error is Win32Exception or IOException or UnauthorizedAccessException or ArgumentException or NotSupportedException)
            {
                return false;
            }
            foreach (var registration in registrations.Values)
            {
                if (BlocksTransfer(registration, registration.Path, source, move) ||
                    BlocksTransfer(registration, registration.Path, actual, move) ||
                    (registration.Canonical is { } canonical && BlocksTransfer(registration, canonical, actual, move)) ||
                    (resolved.TryGetValue(registration.Id, out var known) && BlocksTransfer(registration, known.Root.Actual, actual, move)))
                    return false;
            }
        }
        return true;
    }
}
