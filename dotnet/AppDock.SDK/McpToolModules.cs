using System.Text.Json;

namespace AppDock.SDK;

public sealed record McpToolSettingsSnapshot(string Revision, IReadOnlyDictionary<string, JsonElement> Value, string? StorageScope = null);
public sealed record McpToolRequest(string ExecutionId, string ModuleId, string Name, JsonElement Input, McpToolSettingsSnapshot Settings);

/// <summary>Handles only MCP tools declared by this Applet's manifest.</summary>
public interface IMcpToolModuleProvider
{
    Task<JsonElement> ExecuteMcpToolAsync(McpToolRequest request, CancellationToken cancellationToken);
}
