import { hostText } from './i18n';
export function webUrl(raw: unknown): string {
  if (typeof raw !== 'string' || raw.length > 4096 || /[\x00-\x20\x7f]/.test(raw))
    throw Error(hostText('services.sharedWebContent.url'));
  const url = new URL(raw);
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password)
    throw Error(hostText('services.sharedWebContent.unsafeUrl'));
  return url.href;
}
