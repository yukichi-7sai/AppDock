using System.Text.Json;
using System.Text.Json.Serialization;

namespace AppDock.SDK;

public record CacheKey(string Key, [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] string? Revision = null);
public sealed record CacheWrite(string Key, string Ticket, JsonElement Value, string? Revision = null) : CacheKey(Key, Revision);
public sealed record CacheLookup(bool Hit, string? Ticket, JsonElement Value);
public sealed record CacheBatch<T>(string Collection, int Version, IReadOnlyList<T> Items,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] string? RunId = null);
public sealed record CacheResult<T>(IReadOnlyList<T> Items);

public interface ICacheService
{
    Task<CacheResult<CacheLookup>> GetManyAsync(CacheBatch<CacheKey> request, CancellationToken cancellationToken = default);
    Task<CacheResult<string>> SetManyAsync(CacheBatch<CacheWrite> request, CancellationToken cancellationToken = default);
}
