function denNativeDirectoryUnavailable(error) {
  // uiWorkspace.pickDirectory currently flattens the Remote failure to Error.
  // Recognize only the installed controller's exact browse-backend rejection.
  return error?.rpcError?.code === 'directory-picker/unavailable' ||
    error?.message === 'directory picker failed: directoryPicker.pick needs the native capability; the composed picker serves "browse"'
}

// The native dialog and a submitted Host write may not support cancellation.
// Stop waiting for their UI result on abort; still observe late rejections.
function denAwaitDirectoryResult(start, signal) {
  if (!signal) return start()
  if (signal.aborted) return null
  return new Promise((resolve, reject) => {
    const end = (finish, result) => {
      signal.removeEventListener('abort', abort)
      finish(result)
    }
    const abort = () => end(resolve, null)
    signal.addEventListener('abort', abort, { once: true })
    try {
      Promise.resolve(start()).then(value => end(resolve, value), error => end(reject, error))
    } catch (error) { end(reject, error) }
  })
}

// supportsNative enables a native attempt; method presence alone is not a
// capability check. A fallback can either return a path, or own the commit UI
// itself so its Cancel/Escape remains available during workspace creation.
export async function denPickWorkspaceDirectory({
  uiWorkspace, createWorkspace, supportsNative, pickFallback, commitFallback, guard = () => true, signal,
}) {
  const current = () => !signal?.aborted && guard()
  if (!current()) return null
  const commit = async (path, ownerSignal = signal) => {
    if (!current() || ownerSignal?.aborted || typeof path !== 'string' || !path) return null
    // The Workspace create API does not take a caller signal. After submission,
    // only its UI result can be retired, not the committed Host write.
    const workspace = await denAwaitDirectoryResult(() => createWorkspace({ path }), ownerSignal)
    return current() && !ownerSignal?.aborted ? workspace : null
  }
  const fallback = async () => {
    if (!current()) return null
    if (commitFallback) return denAwaitDirectoryResult(() => commitFallback({ signal, commit }), signal)
    return pickFallback ? commit(await denAwaitDirectoryResult(() => pickFallback({ signal }), signal)) : null
  }

  try {
    if (!supportsNative) return await fallback()
    let path
    try { path = await denAwaitDirectoryResult(() => uiWorkspace.pickDirectory(), signal) }
    catch (error) {
      if ((!pickFallback && !commitFallback) || !denNativeDirectoryUnavailable(error)) throw error
      return await fallback()
    }
    return await commit(path)
  } catch (error) {
    if (!current()) return null
    throw error
  }
}
