import { hostText } from '../../../shared/i18n';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { atomicWrite } from '../../core/settings/settings';

export interface OwnedAntigravityRegistration {
  serverName: string;
  hash: string;
}

export interface AntigravityServerEntry {
  url: string;
  headers: { Authorization: string };
}

const hash = (text: string) => createHash('sha256').update(text).digest('hex');

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function canonicalValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalValue);
  if (!isPlainObject(value)) return value;
  const sorted = Object.create(null) as Record<string, unknown>;
  for (const key of Object.keys(value).sort()) sorted[key] = canonicalValue(value[key]);
  return sorted;
}

export function canonicalEntryHash(entry: unknown): string {
  return hash(JSON.stringify(canonicalValue(entry)));
}

export function antigravityServerName(value: unknown): string {
  if (
    typeof value !== 'string' ||
    value !== value.trim() ||
    !/^[A-Za-z][A-Za-z0-9_-]{0,63}$/.test(value)
  )
    throw Error(hostText('services.antigravityRegistration.invalidName'));
  return value;
}

export function antigravityConfigPath(file: unknown): string {
  if (
    typeof file !== 'string' ||
    !path.isAbsolute(file) ||
    path.basename(file).toLowerCase() !== 'mcp_config.json'
  )
    throw Error(hostText('services.antigravityRegistration.absolutePathRequired'));
  return path.resolve(file);
}

export function antigravityServerEntry(endpoint: string, token: string): AntigravityServerEntry {
  if (!/^http:\/\/127\.0\.0\.1:\d+\/mcp$/.test(endpoint) || !/^[a-f0-9]{64}$/.test(token))
    throw Error(hostText('services.antigravityRegistration.invalidRegistration'));
  return {
    url: endpoint,
    headers: { Authorization: `Bearer ${token}` },
  };
}

function read(file: string): string {
  if (!fs.existsSync(file)) return '';
  const stat = fs.lstatSync(file);
  if (!stat.isFile() || stat.isSymbolicLink())
    throw Error(hostText('services.antigravityRegistration.unsafeFile'));
  return fs.readFileSync(file, 'utf8');
}

function parseConfig(text: string): Record<string, unknown> {
  const cleaned = text.replace(/^\uFEFF/, '');
  if (!cleaned.trim()) return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    throw Error(hostText('services.antigravityRegistration.invalidJson'));
  }
  if (!isPlainObject(parsed))
    throw Error(hostText('services.antigravityRegistration.invalidJson'));
  if (parsed.mcpServers !== undefined && !isPlainObject(parsed.mcpServers))
    throw Error(hostText('services.antigravityRegistration.invalidJson'));
  return parsed;
}

function getServers(config: Record<string, unknown>): Record<string, unknown> {
  return isPlainObject(config.mcpServers) ? config.mcpServers : {};
}

function copySafeObject(source: Record<string, unknown>): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  for (const key of Object.keys(source)) {
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
    result[key] = source[key];
  }
  return result;
}

// Preserve extra Antigravity server options and custom headers while replacing
// connection/auth fields and clearing conflicting transports or credentials.
function repairedServer(current: unknown, expected: AntigravityServerEntry) {
  const base = isPlainObject(current) ? current : {};
  const next: Record<string, unknown> = { ...copySafeObject(base), ...expected };
  for (const key of [
    'serverUrl',
    'httpUrl',
    'sseUrl',
    'command',
    'args',
    'env',
    'cwd',
    'oauth',
    'authProviderType',
  ])
    delete next[key];
  const headers: Record<string, unknown> = isPlainObject(base.headers)
    ? copySafeObject(base.headers)
    : {};
  for (const key of Object.keys(headers))
    if (key.toLowerCase() === 'authorization') delete headers[key];
  next.headers = { ...headers, ...expected.headers };
  return next;
}

function cloneWithoutServer(config: Record<string, unknown>, serverName?: string) {
  const copy = structuredClone(config);
  if (serverName && isPlainObject(copy.mcpServers)) delete copy.mcpServers[serverName];
  if (isPlainObject(copy.mcpServers) && !Object.keys(copy.mcpServers).length)
    delete copy.mcpServers;
  return copy;
}

function serializeConfig(config: Record<string, unknown>): string {
  return JSON.stringify(config, null, 2) + '\n';
}

function registrationPlan(
  file: string,
  name: string,
  expected: AntigravityServerEntry,
  owned: OwnedAntigravityRegistration | undefined,
  remove: boolean,
) {
  antigravityServerName(name);
  const resolved = antigravityConfigPath(file);
  const before = read(resolved);
  const config = parseConfig(before);
  const servers = getServers(config);
  const ownedName = owned ? antigravityServerName(owned.serverName) : undefined;
  const hasOwnedEntry = ownedName !== undefined && Object.hasOwn(servers, ownedName);
  const hasNamedEntry = Object.hasOwn(servers, name);

  if (remove) {
    if (!hasOwnedEntry) {
      if (hasNamedEntry)
        throw Error(hostText('services.antigravityRegistration.nameConflict'));
      return {
        before,
        next: before,
        changed: false,
        name: ownedName ?? name,
        revision: hash(before),
        nextEntry: undefined,
      };
    }
    const targetName = ownedName!;
    const current = servers[targetName];
    const desiredEqual =
      targetName === name && isDeepStrictEqual(current, expected);
    const changed =
      !desiredEqual && canonicalEntryHash(current) !== owned!.hash;
    const nextConfig = structuredClone(config);
    if (isPlainObject(nextConfig.mcpServers)) delete nextConfig.mcpServers[targetName];
    const next = serializeConfig(nextConfig);
    const parsedNext = parseConfig(next);
    if (
      !isDeepStrictEqual(
        cloneWithoutServer(config, targetName),
        cloneWithoutServer(parsedNext),
      )
    )
      throw Error(hostText('services.antigravityRegistration.otherSettings'));
    return {
      before,
      next,
      changed,
      name: targetName,
      revision: hash(before),
      nextEntry: undefined,
    };
  }

  if (hasOwnedEntry && ownedName !== name)
    throw Error(hostText('services.antigravityRegistration.renameRequiresRemoval'));
  if (!hasOwnedEntry && hasNamedEntry)
    throw Error(hostText('services.antigravityRegistration.nameConflict'));

  const current = hasOwnedEntry ? servers[name] : undefined;
  const repaired = current !== undefined ? repairedServer(current, expected) : expected;
  const changed =
    hasOwnedEntry &&
    !isDeepStrictEqual(current, expected) &&
    canonicalEntryHash(current) !== owned!.hash;

  const nextConfig = structuredClone(config);
  const nextServers = isPlainObject(nextConfig.mcpServers) ? { ...nextConfig.mcpServers } : {};
  nextServers[name] = repaired;
  nextConfig.mcpServers = nextServers;
  const next = serializeConfig(nextConfig);
  const parsedNext = parseConfig(next);
  if (
    !isDeepStrictEqual(
      cloneWithoutServer(config, hasOwnedEntry ? name : undefined),
      cloneWithoutServer(parsedNext, name),
    )
  )
    throw Error(hostText('services.antigravityRegistration.otherSettings'));
  if (!isDeepStrictEqual(getServers(parsedNext)[name], repaired))
    throw Error(hostText('services.antigravityRegistration.registrationFailed'));

  return {
    before,
    next,
    changed,
    name,
    revision: hash(before),
    nextEntry: repaired,
  };
}

export function previewAntigravityRegistrationChange(
  file: string,
  name: string,
  expected: AntigravityServerEntry,
  owned: OwnedAntigravityRegistration | undefined,
  remove = false,
) {
  const plan = registrationPlan(file, name, expected, owned, remove);
  return { requiresConfirmation: plan.changed, name: plan.name, revision: plan.revision };
}

export function antigravityRegistrationStatus(
  file: string,
  name: string,
  expected: AntigravityServerEntry,
  owned?: OwnedAntigravityRegistration,
) {
  try {
    antigravityServerName(name);
    const config = parseConfig(read(antigravityConfigPath(file)));
    const servers = getServers(config);
    const ownedName = owned ? antigravityServerName(owned.serverName) : undefined;
    const hasOwnedEntry = ownedName !== undefined && Object.hasOwn(servers, ownedName);
    const hasNamedEntry = Object.hasOwn(servers, name);

    if (!hasOwnedEntry) {
      if (!hasNamedEntry) return { registration: 'absent' as const };
      return {
        registration: 'conflict' as const,
        registrationError: hostText('services.antigravityRegistration.nameConflict'),
      };
    }

    if (ownedName !== name) {
      return {
        registration: 'conflict' as const,
        registrationError: hostText('services.antigravityRegistration.nameChanged'),
      };
    }

    const current = servers[name];
    if (isDeepStrictEqual(current, repairedServer(current, expected)))
      return { registration: 'registered' as const };

    return {
      registration: 'conflict' as const,
      registrationError:
        canonicalEntryHash(current) === owned!.hash
          ? hostText('services.antigravityRegistration.repairRequired')
          : hostText('services.antigravityRegistration.registrationChanged'),
    };
  } catch (error) {
    return { registration: 'conflict' as const, registrationError: (error as Error).message };
  }
}

export function changeAntigravityRegistration(
  file: string,
  name: string,
  expected: AntigravityServerEntry,
  owned: OwnedAntigravityRegistration | undefined,
  remove = false,
  confirmedRevision?: string,
): OwnedAntigravityRegistration | undefined {
  const resolved = antigravityConfigPath(file);
  const plan = registrationPlan(resolved, name, expected, owned, remove);
  if (confirmedRevision !== undefined && confirmedRevision !== plan.revision)
    throw Error(hostText('services.antigravityRegistration.settingsChanged'));
  if (plan.changed && confirmedRevision === undefined)
    throw Error(hostText('services.antigravityRegistration.externallyChanged'));
  if (remove && plan.next === plan.before) return undefined;
  if (read(resolved) !== plan.before)
    throw Error(hostText('services.antigravityRegistration.settingsChanged'));
  if (plan.before) atomicWrite(resolved + '.appdock-backup', plan.before);
  atomicWrite(resolved, plan.next);
  return remove
    ? undefined
    : { serverName: plan.name, hash: canonicalEntryHash(plan.nextEntry) };
}
