using System.Globalization;
using System.Security.Claims;
using System.Security.Cryptography;
using System.Security.Principal;
using System.Text;
using System.Text.RegularExpressions;

namespace AppDock.ElevationHost;

// Inspection and on-demand start both use the caller's token.
internal static class LaunchInspection
{
    internal sealed record Request(string Prefix, string Executable, string Arguments,
        string OperationsExecutable, string OperationsArguments);
    internal sealed record OperationsRequest(string Prefix, string Arguments, int OwnerPid, string PipeName);
    internal sealed record State(bool AdministratorAccount, bool Elevated, string Sid, string? Xml,
        bool Registered, bool TaskElevated, string? OperationsXml, bool OperationsRegistered,
        bool TaskValid, bool OperationsValid, LegacyTask[] LegacyTasks);
    internal sealed record LegacyTask(string Name, string Xml, bool Elevated, bool Operations);
    internal sealed record Owner(int Actions, string Executable, string Arguments, string User,
        int LogonType, int RunLevel);

    internal static bool AdministratorAccount(IEnumerable<Claim> claims) => claims.Any(claim =>
        claim.Value == "S-1-5-32-544" &&
        (claim.Type == ClaimTypes.GroupSid || claim.Type == ClaimTypes.DenyOnlySid));

    internal static object? FindTask(Func<object> read)
    {
        try { return read(); }
        // COM interop may translate this HRESULT to FileNotFoundException instead of COMException.
        catch (Exception error) when (error.HResult == unchecked((int)0x80070002)) { return null; }
    }

    internal static void ValidateOwner(Owner owner, string executable, string arguments, string sid, bool operations)
    {
        var user = owner.User.StartsWith("S-1-", StringComparison.OrdinalIgnoreCase) ? owner.User :
            ((SecurityIdentifier)new NTAccount(owner.User).Translate(typeof(SecurityIdentifier))).Value;
        if (owner.Actions != 1 || !string.Equals(owner.Executable, executable, StringComparison.OrdinalIgnoreCase) ||
            !string.Equals(owner.Arguments, arguments, StringComparison.Ordinal) ||
            !string.Equals(user, sid, StringComparison.OrdinalIgnoreCase) || owner.LogonType != 3 ||
            (operations && owner.RunLevel != 1))
            throw new UnauthorizedAccessException("AppDock task ownership mismatch");
    }

    internal static void Validate(dynamic task, string executable, string arguments, string sid, bool operations)
    {
        dynamic definition = task.Definition;
        if ((int)definition.Actions.Count != 1) throw new UnauthorizedAccessException("AppDock task ownership mismatch");
        dynamic action = definition.Actions.Item(1);
        if ((int)action.Type != 0) throw new UnauthorizedAccessException("AppDock task action mismatch");
        ValidateOwner(new Owner((int)definition.Actions.Count, (string)action.Path, (string?)action.Arguments ?? "",
            (string)definition.Principal.UserId, (int)definition.Principal.LogonType, (int)definition.Principal.RunLevel),
            executable, arguments, sid, operations);
    }

    internal static bool Valid(object? task, string executable, string arguments, string sid, bool operations)
    {
        if (task is null) return true;
        try { Validate(task, executable, arguments, sid, operations); return true; }
        catch (UnauthorizedAccessException) { return false; }
        catch (IdentityNotMappedException) { return false; }
    }

    internal static bool LegacyOwner(string name, string description, Owner owner, string sid, bool operations)
    {
        if (owner.Actions != 1 || owner.LogonType != 3 || (operations && owner.RunLevel != 1)) return false;
        var user = owner.User.StartsWith("S-1-", StringComparison.OrdinalIgnoreCase) ? owner.User :
            ((SecurityIdentifier)new NTAccount(owner.User).Translate(typeof(SecurityIdentifier))).Value;
        if (!string.Equals(user, sid, StringComparison.OrdinalIgnoreCase)) return false;
        var executable = owner.Executable;
        string directory;
        if (operations) {
            const string suffix = @"\resources\dotnet-host\elevation\AppDock.ElevationHost.exe";
            if (!executable.EndsWith(suffix, StringComparison.OrdinalIgnoreCase) ||
                description != "AppDock.at365 administrator operations") return false;
            directory = executable[..^suffix.Length];
            executable = Path.Combine(directory, "AppDock.at365.exe");
            if (owner.Arguments != $"\"--broker\" \"$(Arg0)\" \"$(Arg1)\" \"{directory}\" \"{executable}\"") return false;
        } else {
            if (!string.Equals(Path.GetFileName(executable), "AppDock.at365.exe", StringComparison.OrdinalIgnoreCase) ||
                owner.Arguments != "" || description != "AppDock.at365 logon startup") return false;
            directory = Path.GetDirectoryName(executable)!;
        }
        var hash = Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(
            executable.ToLowerInvariant() + "\n" + directory.ToLowerInvariant())))[..20];
        return name == $"AppDock.at365-{hash}-{sid}" + (operations ? "-operations" : "");
    }

    private static LegacyTask[] ReadLegacy(dynamic folder, string sid)
    {
        var result = new List<LegacyTask>();
        foreach (dynamic task in folder.GetTasks(1)) {
            string name = task.Name;
            if (!Regex.IsMatch(name, "^AppDock\\.at365-[a-f0-9]{20}-" + Regex.Escape(sid) + "(-operations)?$")) continue;
            dynamic definition = task.Definition;
            if ((int)definition.Actions.Count != 1 || (int)definition.Actions.Item(1).Type != 0) continue;
            dynamic action = definition.Actions.Item(1);
            bool operations = name.EndsWith("-operations", StringComparison.Ordinal);
            try {
                if (!LegacyOwner(name, (string)definition.RegistrationInfo.Description,
                    new Owner(1, (string)action.Path, (string?)action.Arguments ?? "", (string)definition.Principal.UserId,
                        (int)definition.Principal.LogonType, (int)definition.Principal.RunLevel), sid, operations)) continue;
            } catch (IdentityNotMappedException) { continue; }
            result.Add(new LegacyTask(name, (string)task.Xml, (int)definition.Principal.RunLevel == 1, operations));
        }
        return result.ToArray();
    }

    private static dynamic OpenTaskFolder()
    {
        dynamic service = Activator.CreateInstance(Type.GetTypeFromProgID("Schedule.Service") ??
            throw new InvalidOperationException("Task Scheduler unavailable"))!;
        service.Connect();
        return service.GetFolder("\\");
    }

    internal static void StartOperations(OperationsRequest request, string executable)
    {
        var pid = request.OwnerPid.ToString(CultureInfo.InvariantCulture);
        if (request.OwnerPid <= 0 ||
            !Regex.IsMatch(request.Prefix, @"\AAppDock\.at365-(?:[a-f0-9]{20}-)?\z") ||
            !Regex.IsMatch(request.PipeName, $@"\Aappdock-operations-{pid}-[a-f0-9-]+\z") ||
            !request.Arguments.StartsWith("\"--broker\" \"$(Arg0)\" \"$(Arg1)\" ", StringComparison.Ordinal))
            throw new UnauthorizedAccessException("Invalid AppDock operations request");

        using var identity = WindowsIdentity.GetCurrent();
        var sid = identity.User?.Value ?? throw new UnauthorizedAccessException();
        dynamic folder = OpenTaskFolder();
        var task = FindTask(() => (object)folder.GetTask(request.Prefix + sid + "-operations"));
        RunOperationsTask(task, executable, sid, request);
    }

    internal static void RunOperationsTask(object? task, string executable, string sid, OperationsRequest request)
    {
        if (task is null) throw new FileNotFoundException("Administrator operations task not found");
        dynamic operations = task;
        Validate(operations, executable, request.Arguments, sid, true);
        if (!(bool)operations.Enabled) throw new UnauthorizedAccessException("Administrator operations task disabled");
        operations.Run(new[] { request.OwnerPid.ToString(CultureInfo.InvariantCulture), request.PipeName });
    }

    internal static State Read(Request request)
    {
        using var identity = WindowsIdentity.GetCurrent();
        var sid = identity.User?.Value ?? throw new UnauthorizedAccessException();
        dynamic folder = OpenTaskFolder();
        dynamic? task = FindTask(() => (object)folder.GetTask(request.Prefix + sid));
        dynamic? operations = FindTask(() => (object)folder.GetTask(request.Prefix + sid + "-operations"));
        // The exact user task names are ours to repair or remove. Never execute
        // mismatching actions; return their validity so OFF remains possible.
        bool taskValid = Valid(task, request.Executable, request.Arguments, sid, false);
        bool operationsValid = Valid(operations, request.OperationsExecutable, request.OperationsArguments, sid, true);
        return new State(AdministratorAccount(identity.UserClaims),
            new WindowsPrincipal(identity).IsInRole(WindowsBuiltInRole.Administrator), sid,
            task is null ? null : (string)task.Xml, taskValid && task is not null && (bool)task.Enabled,
            task is not null && (int)task.Definition.Principal.RunLevel == 1,
            operations is null ? null : (string)operations.Xml,
            operationsValid && operations is not null && (bool)operations.Enabled, taskValid, operationsValid,
            request.Prefix == "AppDock.at365-" ? ReadLegacy(folder, sid) : []);
    }
}
