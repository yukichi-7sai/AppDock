import { hostText } from './i18n';
import { validAppletRepository } from './versions';

export function githubRepositorySource(source: string) {
  if (source.startsWith('github:')) {
    const repository = source.slice(7);
    return validAppletRepository(repository) ? { repository, tag: undefined } : undefined;
  }
  const tree = source.match(
    /^https:\/\/github\.com\/([^/?#]+\/[^/?#]+)\/tree\/(?:main|HEAD)\/([^/?#]+)\/?(?:\?[^#]*)?$/,
  );
  if (tree) {
    const repository = tree[1] + '/' + tree[2];
    return validAppletRepository(repository) ? { repository, tag: undefined } : undefined;
  }
  const match = source.match(
    /^https:\/\/github\.com\/([A-Za-z0-9-]+\/[A-Za-z0-9._-]+)(?:\/releases(?:\/latest|\/tag\/([A-Za-z0-9._+-]+))?\/?)?$/i,
  );
  return match && validAppletRepository(match[1])
    ? { repository: match[1], tag: match[2] }
    : undefined;
}

export function repositoryUpdateUrl(repository: string) {
  const [owner, repo, folder] = repository.split('/');
  return `https://raw.githubusercontent.com/${owner}/${repo}/HEAD/${folder ? folder + '/' : ''}update.json`;
}

export function repositoryPage(repository: string) {
  const [owner, repo, folder] = repository.split('/');
  return `https://github.com/${owner}/${repo}${folder ? '/tree/HEAD/' + folder : ''}`;
}

export function repositoryAssetUrl(repository: string, tag: string, file: string) {
  return `https://github.com/${repository.split('/').slice(0, 2).join('/')}/releases/download/${encodeURIComponent(tag)}/${file.split('/').map(encodeURIComponent).join('/')}`;
}

// A saved source is a publish directory/update.json, an HTTP(S) feed, or a GitHub repository.
export function validateUpdateSource(value: unknown, posix = false): asserts value is string {
  if (typeof value !== 'string' || value.length > 4096 || /[\x00-\x1f]/.test(value))
    throw Error(hostText('services.sharedUpdateSources.length'));
  if (!value.trim()) return;
  if (posix && /^\/[^/]/.test(value)) return;
  if (/^github:/i.test(value)) {
    if (!value.startsWith('github:') || !validAppletRepository(value.slice(7)))
      throw Error(hostText('services.sharedUpdateSources.githubSyntax'));
    return;
  }
  if (/^https?:\/\//i.test(value)) {
    const url = new URL(value);
    if (url.username || url.password || url.hash)
      throw Error(hostText('services.sharedUpdateSources.unsafeUrl'));
    if (url.hostname === 'github.com' && /^\/[^/]+\/[^/]+\/tree\//i.test(url.pathname) &&
        !githubRepositorySource(value))
      throw Error(hostText('services.sharedUpdateSources.githubFolder'));
    return;
  }
  if (!/^[A-Za-z]:[\\/]/.test(value) && !/^\\\\[^\\/]+\\[^\\/]+/.test(value))
    throw Error(hostText('services.sharedUpdateSources.invalidSource'));
  if (/^\\\\[?.]\\/.test(value)) throw Error(hostText('services.sharedUpdateSources.devicePath'));
}
