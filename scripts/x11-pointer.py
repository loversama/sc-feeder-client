"""Real pointer input on an X display (XTEST): the window manager and the app see it as a mouse, unlike
Electron's sendInputEvent or a DOM click, which never meet the window's drag area. Used by window-buttons-check.mjs.
Commands on stdin, one per line: move X Y | down | up   (pixels of the display). Answers "ok"."""
import ctypes, sys
x = ctypes.CDLL('libX11.so.6'); t = ctypes.CDLL('libXtst.so.6')
x.XOpenDisplay.restype = ctypes.c_void_p
for f in (x.XSync, t.XTestFakeMotionEvent, t.XTestFakeButtonEvent): f.restype = ctypes.c_int
d = ctypes.c_void_p(x.XOpenDisplay(None))
if not d: sys.exit('no X display')
for line in sys.stdin:
    c = line.split()
    if not c: continue
    if c[0] == 'move': t.XTestFakeMotionEvent(d, -1, int(c[1]), int(c[2]), ctypes.c_ulong(0))
    else: t.XTestFakeButtonEvent(d, 1, 1 if c[0] == 'down' else 0, ctypes.c_ulong(0))
    x.XSync(d, 0)
    print('ok', flush=True)
