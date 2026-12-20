"""Trusted bootstrap for one throwaway Python cell. No submitted code before confinement."""
import ctypes
import io
import os
import resource
import sys


def confine():
    for key, limit in [(resource.RLIMIT_CORE, 0), (resource.RLIMIT_CPU, 15),
                       (resource.RLIMIT_NOFILE, 64), (resource.RLIMIT_FSIZE, 4 << 20)]:
        resource.setrlimit(key, (limit, limit))
    sandbox = ctypes.CDLL('/usr/lib/libsandbox.1.dylib')
    init = sandbox.sandbox_init_with_parameters
    init.argtypes = [ctypes.c_char_p, ctypes.c_uint64, ctypes.POINTER(ctypes.c_char_p), ctypes.POINTER(ctypes.c_char_p)]
    init.restype = ctypes.c_int
    args = (ctypes.c_char_p * 5)(b'RUNTIME', os.fsencode(sys.base_prefix), b'CELL', os.fsencode(os.getcwd()), None)
    error = ctypes.c_char_p()
    policy = b'''(version 1)
        (deny default)
        (allow file-read* file-map-executable (subpath (param "RUNTIME"))
            (subpath "/usr/lib") (subpath "/System/Library") (literal "/dev/urandom"))
        (allow sysctl-read)
        (allow file-read-metadata (literal "/"))
        (allow file-read* file-write* (literal "/dev/null") (subpath (param "CELL")))'''
    if init(policy, 0, args, ctypes.byref(error)) != 0:
        raise RuntimeError('macOS isolation unavailable')
    # -I -S: never run site hooks or add the workspace or user site to sys.path.
    sys.path.append(os.path.join(sys.base_prefix, 'lib', 'python3.14', 'site-packages'))


confine()
source = sys.stdin.buffer.read(32769)
if len(source) > 32768:
    raise ValueError('Cell too large')
namespace = {'__name__': '__main__'}
exec(compile(source.decode('utf-8'), '<chat>', 'exec'), namespace)
plt = sys.modules.get('matplotlib.pyplot')
if plt is not None and plt.get_fignums():
    image = io.BytesIO()
    plt.gcf().savefig(image, format='png', dpi=125, facecolor='white')
    with os.fdopen(3, 'wb') as pipe:
        pipe.write(image.getbuffer())
