import { aiObject } from '../../../shared/ai';
import { hostText } from '../../../shared/i18n';
import type { AiSecrets } from '../../core/security/ai-secrets';

type Connection = { id: string; baseUrl: string; authentication?: 'none' | 'bearer' };

/** Resolve a local dialog's copy source without returning its secret to the renderer. */
export async function generationCopyKey<T extends Connection>(
  target: T,
  key: unknown,
  copySource: unknown,
  connections: T[],
  secrets: AiSecrets,
) {
  if (copySource == null) return key;
  const conflict = () => {
    throw Error(hostText('settings.generation.copyConflict'));
  };
  if (
    !aiObject(copySource) ||
    !aiObject(copySource.connection) ||
    typeof copySource.keyRevision !== 'string' ||
    Object.keys(copySource).some((k) => !['connection', 'keyRevision'].includes(k))
  )
    return conflict();
  const original = copySource.connection;
  const source = connections.find((c) => c.id === original.id);
  if (
    !source ||
    connections.some((c) => c.id === target.id) ||
    JSON.stringify(source) !== JSON.stringify(copySource.connection) ||
    secrets.revision(source.id) !== copySource.keyRevision
  )
    return conflict();
  if (target.authentication === 'none' || key != null) return key;
  if (target.baseUrl !== source.baseUrl)
    throw Error(hostText('settings.generation.copyKeyRequired'));
  const inherited = source.authentication === 'none' ? undefined : await secrets.key(source);
  if (target.authentication === 'bearer' && !inherited)
    throw Error(hostText('settings.generation.copyKeyRequired'));
  return inherited;
}
