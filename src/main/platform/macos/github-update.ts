import { repositoryAssetUrl } from '../../../shared/update-sources';

export const repository = 'yukichi-7sai/AppDock';
const root = 'https://github.com/' + repository + '/releases/';
const hosts = new Set([
  'release-assets.githubusercontent.com',
  'objects.githubusercontent.com',
  'github-releases.githubusercontent.com',
]);
export type GithubSource = { fetcher: typeof fetch };

// Only the fixed public repository and GitHub's release asset storage are allowed.
// Never propagate a signed redirect URL into settings or reports.
function redirectUrl(location: string, current: URL, name: string, version?: string) {
  const url = new URL(location, current);
  if (url.protocol !== 'https:' || url.port || url.username || url.password || url.hash)
    throw Error('redirect');
  if (hosts.has(url.hostname)) return url;
  const prefix = '/' + repository + '/releases/download/';
  const tag = url.pathname.slice(prefix.length).split('/')[0];
  if (
    url.hostname !== 'github.com' ||
    !/^v\d+\.\d+\.\d+$/.test(tag) ||
    (version && tag !== 'v' + version) ||
    url.pathname !== prefix + tag + '/' + name
  )
    throw Error('redirect');
  return url;
}

export async function* readGithub(
  source: GithubSource,
  name: string,
  limit: number,
  version?: string,
) {
  let url = new URL(
    version
      ? repositoryAssetUrl(repository, 'v' + version, name)
      : root + 'latest/download/' + name,
  );
  const signal = AbortSignal.timeout(version ? 300000 : 15000);
  try {
    for (let hop = 0; hop <= 5; hop++) {
      const response = await source.fetcher(url.href, {
        redirect: 'manual',
        credentials: 'omit',
        cache: 'no-store',
        signal,
      });
      try {
        if ([301, 302, 303, 307, 308].includes(response.status)) {
          const next = response.headers.get('location');
          if (!next) throw Error('redirect');
          url = redirectUrl(next, url, name, version);
          continue;
        }
        if (response.status === 404) throw Error('missing');
        if (response.status !== 200 || !response.body) throw Error('network');
        if (Number(response.headers.get('content-length')) > limit) throw Error('size');
        const reader = response.body.getReader();
        try {
          for (;;) {
            const { done, value } = await reader.read();
            if (done) return;
            limit -= value.byteLength;
            if (limit < 0) throw Error('size');
            yield Buffer.from(value);
          }
        } finally {
          reader.releaseLock();
        }
      } finally {
        await response.body?.cancel().catch(() => {});
      }
    }
    throw Error('redirect');
  } catch (error) {
    if (error instanceof Error && ['missing', 'size', 'redirect'].includes(error.message))
      throw error;
    throw Error('network');
  }
}
