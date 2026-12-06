/** Optional directory notifications do not prove that a file read or save failed. */
export function shouldNotifyFileWatchFailure(
  error: NodeJS.ErrnoException & { nativeCode?: number },
  ownerHandlesFailure: boolean,
  assistanceEnabled: boolean,
) {
  if (ownerHandlesFailure || assistanceEnabled) return false;
  return (
    !['ENOENT', 'ABORT_ERR', 'ECANCELED'].includes(error.code ?? '') && error.nativeCode !== 995
  ); // ERROR_OPERATION_ABORTED: cancellation, not a failed file operation.
}

/** Access denial and rejected paths retain their own unavailable state. */
export function disconnectedRoot(error: unknown) {
  const code = (error as NodeJS.ErrnoException | undefined)?.code;
  return (
    !!code &&
    [
      'ENOENT',
      'ENOTDIR',
      'EIO',
      'UNKNOWN',
      'ENETDOWN',
      'ENETUNREACH',
      'EHOSTDOWN',
      'EHOSTUNREACH',
      'ECONNRESET',
      'ECONNREFUSED',
      'ETIMEDOUT',
    ].includes(code)
  );
}
