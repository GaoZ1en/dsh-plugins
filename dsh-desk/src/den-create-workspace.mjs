function denNativeDirectoryUnavailable(error) {
  // uiWorkspace.pickDirectory currently flattens the Remote failure to Error.
  // Recognize only the installed controller's exact browse-backend rejection.
  return error?.rpcError?.code === 'directory-picker/unavailable' ||
    error?.message === 'directory picker failed: directoryPicker.pick needs the native capability; the composed picker serves "browse"'
}

// supportsNative enables a native attempt; method presence alone is not a
// capability check. pickFallback({ signal }) resolves to a Host path or null.
export async function denPickWorkspaceDirectory({
  uiWorkspace, createWorkspace, supportsNative, pickFallback, guard = () => true, signal,
}) {
  const current = () => !signal?.aborted && guard()
  if (!current()) return null

  try {
    let path
    if (supportsNative) {
      try { path = await uiWorkspace.pickDirectory() }
      catch (error) {
        if (!pickFallback || !denNativeDirectoryUnavailable(error)) throw error
        if (!current()) return null
        path = await pickFallback({ signal })
      }
    } else path = await pickFallback?.({ signal })
    if (!current() || typeof path !== 'string' || !path) return null

    // The native chooser and Workspace create API do not take a caller signal.
    // Once creation starts, only its UI result can be discarded, not the write.
    const workspace = await createWorkspace({ path })
    return current() ? workspace : null
  } catch (error) {
    if (!current()) return null
    throw error
  }
}
