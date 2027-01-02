import type { AuditNote } from '../../../shared/audit-log';
import type { ExtensionManifest, SettingDefinition } from '../../../shared/contracts';

const secretKey =
  /^(?:authorization|proxyauthorization|cookie|setcookie|password|passwd|passphrase|secret|secretkey|privatekey|apikey|token|accesstoken|refreshtoken|idtoken|credential|credentials|lease|signature|challenge|webhooksecret|clientsecret|encryptedkey|encryptedtoken|ciphertext)$/i;
const keyName = (key: string) => key.replace(/[-_\s]/g, '');
const pointer = (path: string, key: string) =>
  path + '/' + key.replace(/~/g, '~0').replace(/\//g, '~1');
const assignedKey = (value: Record<string, unknown>) =>
  typeof value.key === 'string'
    ? value.key
    : typeof value.path === 'string'
      ? value.path.split('/').at(-1)!.replace(/~1/g, '/').replace(/~0/g, '~')
      : '';
let declaredSecretKeys: (() => Iterable<string>) | undefined;
export function setAuditSecretKeys(provider?: () => Iterable<string>) {
  declaredSecretKeys = provider;
}

function* secretSettingKeys(settings: readonly SettingDefinition[] = []): Generator<string> {
  for (const setting of settings) {
    if (setting.secret) yield setting.key;
  }
}

/** Read current declarations even when the first or last collection page is being saved. */
export function* appletAuditSecretKeys(
  applets: Iterable<{ manifest: ExtensionManifest }>,
): Generator<string> {
  for (const { manifest } of applets) {
    yield* secretSettingKeys(manifest.settings);
    for (const collection of manifest.pageCollections ?? [])
      yield* secretSettingKeys(collection.fields);
  }
}

export interface AuditSecretsOptions {
  includeEnvironment?: boolean;
}
export interface RedactAuditOptions {
  includeEnvironmentSecrets?: boolean;
  rootPath?: string;
  preserveKeys?: boolean;
}
const isEnvironmentKey = (key: string) => ['env', 'environment'].includes(keyName(key).toLowerCase());
export function auditSensitiveContainerKey(key: string) {
  return ['env', 'environment', 'secrets'].includes(keyName(key).toLowerCase());
}

export function auditSecretKey(key: string, declared = new Set(declaredSecretKeys?.() ?? [])) {
  return (
    secretKey.test(keyName(key)) ||
    /(?:apikey|password|credential|secret|token|signature)(?:encrypted|ciphertext)?$/i.test(
      keyName(key),
    ) ||
    declared.has(key)
  );
}

/** Schema annotations supplement semantic keys for an individual external tool. */
export function auditSchemaSecrets(
  schema: unknown,
  value: unknown,
  into = new Set<string>(),
): Set<string> {
  if (!schema || typeof schema !== 'object') return into;
  const s = schema as Record<string, unknown>;
  if (s.$ref) throw Error('AUDIT_SCHEMA_REFERENCE');
  const collect = (v: unknown) => {
    if (typeof v === 'string' && v) into.add(v);
    else if (v && typeof v === 'object') Object.values(v).forEach(collect);
    else if (v !== null && v !== undefined && v !== '') throw Error('AUDIT_SCHEMA_SECRET_TYPE');
  };
  if (s.secret === true || s.writeOnly === true || s.format === 'password') collect(value);
  if (Array.isArray(value)) value.forEach((v) => auditSchemaSecrets(s.items, v, into));
  else if (value && typeof value === 'object') {
    const properties =
      s.properties && typeof s.properties === 'object' && !Array.isArray(s.properties)
        ? (s.properties as Record<string, unknown>)
        : undefined;
    for (const [key, v] of Object.entries(value))
      auditSchemaSecrets(properties?.[key] ?? s.additionalProperties, v, into);
  }
  for (const key of ['allOf', 'anyOf', 'oneOf']) {
    const variants = s[key];
    if (Array.isArray(variants))
      variants.forEach((child: unknown) => auditSchemaSecrets(child, value, into));
  }
  return into;
}

/** Collect only credentials carried by this operation, never scan unrelated secret stores. */
export function auditSecrets(
  value: unknown,
  into = new Set<string>(),
  seen = new Set<object>(),
  declared = new Set(declaredSecretKeys?.() ?? []),
  options: AuditSecretsOptions = {},
) {
  if (typeof value === 'string' && /^\s*[\[{]/.test(value)) {
    try {
      auditSecrets(JSON.parse(value), into, seen, declared, options);
    } catch {
      /* ordinary text */
    }
  }
  if (!value || typeof value !== 'object' || seen.has(value)) return into;
  seen.add(value);
  if (value instanceof Headers) {
    for (const [key, item] of value)
      if (auditSecretKey(key, declared)) {
        into.add(item);
        const bearer = /^(?:Bearer|Basic)\s+(.+)$/i.exec(item);
        if (bearer) into.add(bearer[1]);
      }
    return into;
  }
  if (Array.isArray(value)) {
    value.forEach((item) => auditSecrets(item, into, seen, declared, options));
  } else if (
    Object.getPrototypeOf(value) === Object.prototype ||
    Object.getPrototypeOf(value) === null
  ) {
    for (const [key, item] of Object.entries(value)) {
      const normalized = keyName(key).toLowerCase();
      if (
        auditSecretKey(key, declared) ||
        (key === 'value' &&
          auditSecretKey(assignedKey(value as Record<string, unknown>), declared)) ||
        normalized === 'secrets' ||
        (options.includeEnvironment !== false && isEnvironmentKey(key))
      ) {
        const collect = (v: unknown, visited = new Set<object>()) => {
          if (typeof v === 'string' && v) {
            into.add(v);
            const bearer = /^(?:Bearer|Basic)\s+(.+)$/i.exec(v);
            if (bearer) into.add(bearer[1]);
          } else if (v && typeof v === 'object' && !visited.has(v)) {
            visited.add(v);
            Object.values(v).forEach((child) => collect(child, visited));
          }
        };
        collect(item);
      } else if (!isEnvironmentKey(key)) auditSecrets(item, into, seen, declared, options);
    }
  }
  return into;
}

export function redactAudit(
  value: unknown,
  knownSecrets: Iterable<string> = [],
  options: RedactAuditOptions = {},
) {
  try {
    const declared = new Set(declaredSecretKeys?.() ?? []);
    const notes: AuditNote[] = [];
    const secrets = [
      ...new Set([
        ...knownSecrets,
        ...auditSecrets(value, new Set(), new Set(), declared, {
          includeEnvironment: options.includeEnvironmentSecrets ?? true,
        }),
      ]),
    ]
      .filter(Boolean)
      .flatMap((s) => [s, encodeURIComponent(s), JSON.stringify(s).slice(1, -1)])
      .sort((a, b) => b.length - a.length);
    const ancestors = new Set<object>();
    const note = (path: string, reason: string) => {
      notes.push({ path, reason });
    };
    const text = (input: string, path: string): string => {
      let output = input;
      for (const secret of secrets)
        if (output.includes(secret)) {
          output = output.split(secret).join('[REDACTED]');
        }
      output = output
        .replace(/\b(Bearer|Basic)\s+[A-Za-z0-9+/_=.~-]+/gi, '$1 [REDACTED]')
        .replace(
          /\b((?:api[_-]?key|password|client[_-]?secret|access[_-]?token)\s*[:=]\s*)[^\s,;"'}]+/gi,
          '$1[REDACTED]',
        );
      output = output.replace(/https?:\/\/[^\s<>"']+/gi, (raw) => {
        try {
          const url = new URL(raw);
          url.username = '';
          url.password = '';
          url.hash = '';
          for (const key of [...url.searchParams.keys()]) url.searchParams.set(key, '[REDACTED]');
          // Arbitrary path segments may be signed credentials; keep the endpoint origin only.
          if (url.pathname !== '/') url.pathname = '/[REDACTED]';
          return url.toString();
        } catch {
          return '[REDACTED_URL]';
        }
      });
      if (output !== input) note(path, 'secret-or-url');
      if (/^data:[^;,]+[;,]/i.test(output)) {
        note(path, 'binary-metadata');
        return '[BINARY]';
      }
      // JSON embedded in text (including MCP text results) follows the same recursive policy.
      if (/^\s*[\[{]/.test(output)) {
        try {
          const sanitized = JSON.stringify(visit(JSON.parse(output), path));
          if (path === '/speechText') {
            // Keep spoken JSON indentation only when its literal tokens survived redaction.
            // Comparing the input tokens also catches duplicate keys discarded by JSON.parse.
            const tokens = output.replace(/"(?:\\.|[^"\\])*"|[\t\n\r ]+/g, (part) =>
              part.startsWith('"') ? part : '',
            );
            if (tokens === sanitized) return output;
          }
          return sanitized;
        } catch {
          /* ordinary text */
        }
      }
      return output;
    };
    const visit = (item: unknown, path: string): unknown => {
      if (item === null || typeof item === 'boolean') return item;
      if (typeof item === 'number') return Number.isFinite(item) ? item : null;
      if (typeof item === 'string') return text(item, path);
      if (item === undefined) return undefined;
      if (typeof item !== 'object') {
        note(path, 'unsupported-value');
        return '[UNAVAILABLE]';
      }
      if (ArrayBuffer.isView(item) || item instanceof ArrayBuffer) {
        note(path, 'binary-metadata');
        return { byteLength: item.byteLength, content: '[BINARY]' };
      }
      if (ancestors.has(item)) {
        note(path, 'cyclic-value');
        return '[UNAVAILABLE]';
      }
      if (item instanceof Error) return { code: 'INTERNAL_ERROR' };
      if (item instanceof Date) return item.toISOString();
      if (
        !Array.isArray(item) &&
        Object.getPrototypeOf(item) !== Object.prototype &&
        Object.getPrototypeOf(item) !== null
      ) {
        note(path, 'unsupported-value');
        return '[UNAVAILABLE]';
      }
      ancestors.add(item);
      try {
        if (Array.isArray(item))
          return item.map((child, i) => visit(child, pointer(path, String(i))));
        const result: Record<string, unknown> = Object.create(null);
        const record = item as Record<string, unknown>;
        const binary =
          ['image', 'audio'].includes(String(record.type)) || typeof record.mimeType === 'string';
        for (const [key, child] of Object.entries(record)) {
          const safeKey = options.preserveKeys ? key : text(key, path);
          const at = pointer(path, safeKey);
          if (
            auditSecretKey(key, declared) ||
            (key === 'value' && auditSecretKey(assignedKey(record), declared)) ||
            auditSensitiveContainerKey(key)
          ) {
            result[safeKey] = '[REDACTED]';
            note(at, 'secret-field');
          } else if (/^(?:b64_json|base64|blob|bytes)$/i.test(key) || (binary && key === 'data')) {
            result[safeKey] = '[BINARY]';
            note(at, 'binary-metadata');
          } else result[safeKey] = visit(child, at);
        }
        return result;
      } finally {
        ancestors.delete(item);
      }
    };
    try {
      return { value: visit(value, options.rootPath ?? ''), notes };
    } catch {
      return {
        value: '[UNAVAILABLE]',
        notes: [{ path: options.rootPath ?? '', reason: 'sanitization-failed' }],
      };
    }
  } catch {
    return {
      value: '[UNAVAILABLE]',
      notes: [{ path: options.rootPath ?? '', reason: 'policy-unavailable' }],
    };
  }
}
