import { ipcRenderer, contextBridge } from 'electron';

const MODULE_NAME = 'WebContentsViewPreload';
console.log(`${MODULE_NAME}: Enhanced WebContentsView preload script loaded`);

// Enhanced API - simplified from complex webview guest/host chain
contextBridge.exposeInMainWorld('electronAPI', {
    // Direct authentication API (no complex IPC chain)
    getAuthData: (): Promise<{
        accessToken: string | null;
        refreshToken: string | null;
        user: any | null;
        isAuthenticated: boolean;
    }> => {
        console.log(`${MODULE_NAME}: Getting auth data from main process`);
        return ipcRenderer.invoke('enhanced-auth:get-data');
    },

    // Send new tokens to main process (simplified)
    updateTokens: (tokens: {
        accessToken: string;
        refreshToken: string;
        user?: any;
    }): Promise<boolean> => {
        console.log(`${MODULE_NAME}: Updating tokens in main process`);
        return ipcRenderer.invoke('enhanced-auth:update-tokens', tokens);
    },

    // Request token refresh
    refreshTokens: (): Promise<boolean> => {
        console.log(`${MODULE_NAME}: Requesting token refresh`);
        return ipcRenderer.invoke('enhanced-auth:refresh');
    },

    // Navigation within the same window - INTERNAL ONLY, should not close window
    navigateToSection: (section: string): void => {
        console.log(`${MODULE_NAME}: Internal navigation to: ${section} (will NOT trigger window operations)`);
        
        // Navigate within the WebContentsView only - do not trigger external navigation
        if (typeof window !== 'undefined') {
            const sectionPaths = {
                'profile': '/profile',
                'leaderboard': '/leaderboard', 
                'map': '/map',
                'events': '/events',
                'stats': '/stats',
                'wiki': '/wiki',
                'my-orgs': '/my-orgs'
            };
            
            const path = sectionPaths[section as keyof typeof sectionPaths] || '/';
            console.log(`${MODULE_NAME}: Navigating WebContentsView internally to: ${path}`);
            
            // Use window.location to navigate within the WebContentsView frame only
            const currentUrl = new URL(window.location.href);
            const newUrl = `${currentUrl.origin}${path}${currentUrl.search}`;
            
            // Navigate to the new URL within this WebContentsView frame
            window.location.href = newUrl;
        }
    },

    // DISABLED: External navigation should not be available in WebContentsView
    // This prevents the WebContentsView from accidentally navigating the main window
    navigation: {
        request: (section: string) => {
            console.error(`${MODULE_NAME}: ❌ BLOCKED external navigation request for section: ${section} - WebContentsView should use navigateToSection() instead!`);
            console.error(`${MODULE_NAME}: Use electronAPI.navigateToSection('${section}') for internal navigation`);
            return Promise.resolve({ success: false, error: 'External navigation blocked in WebContentsView' });
        },
        close: (section?: string) => {
            console.error(`${MODULE_NAME}: ❌ BLOCKED external navigation close request - WebContentsView should not close windows!`);
            return Promise.resolve({ success: false, error: 'External navigation blocked in WebContentsView' });
        },
        getState: () => {
            console.log(`${MODULE_NAME}: Getting navigation state`);
            return ipcRenderer.invoke('navigation:get-state');
        },
        onStateChange: (callback: (state: any) => void) => {
            console.log(`${MODULE_NAME}: Setting up navigation state change listener`);
            const listener = (_: any, state: any) => callback(state);
            ipcRenderer.on('navigation-state-changed', listener);
            return () => {
                ipcRenderer.removeListener('navigation-state-changed', listener);
            };
        }
    },

    // Listen for auth updates from main process
    onAuthUpdate: (callback: (authData: any) => void): (() => void) => {
        const listener = (_: any, authData: any) => {
            console.log(`${MODULE_NAME}: Received auth update`);
            callback(authData);
        };
        ipcRenderer.on('auth-data-updated', listener);
        return () => {
            ipcRenderer.removeListener('auth-data-updated', listener);
        };
    }
});

/**
 * The site renews a login by asking the server with its refresh cookie. In the app there is none: the app renews, and
 * answers here. Runs before the site's own scripts. Anything the app has no answer for goes to the server as usual.
 */
contextBridge.executeInMainWorld({
    func: (answer: () => Promise<{ status: number; body: unknown } | null>) => {
        const real = window.fetch;
        window.fetch = async function (this: unknown, input: RequestInfo | URL, init?: RequestInit) {
            const url = input instanceof Request ? input.url : String(input);
            if (/\/api\/auth\/refresh$/.test(url.split('?')[0])) {
                const a = await answer().catch(() => null);
                if (a) return new Response(JSON.stringify(a.body), { status: a.status, headers: { 'content-type': 'application/json' } });
            }
            return real.call(window, input, init);
        };
    },
    args: [() => ipcRenderer.invoke('site-login:renew')],
});

/**
 * Your own position and jump, for the Map page in the app only. The main process decides on every send whether
 * this page may have it (electron/modules/telemetry/own-map.ts); elsewhere nothing ever arrives.
 */
// popOut: only in the main window's website view (asked once, here). The Map pop-out, browsers and older apps
// have no such function, so the site's button shows only where it works.
// isPopout: true in the pop-out window's own map (the website hides its button there too).
let popOutOffered: 'main' | 'popout' | false = false;
try {
    popOutOffered = ipcRenderer.sendSync('voidlog-map:pop-out-offered');
} catch {
    /* an app without it */
}
/*
 * 3D built on the player's own PC, for the website inside the app (contract: helper/local3d/README.md). The main
 * process answers the website's own top page only, and only it can show the question and say yes.
 */
const hear = <T>(channel: string, callback: (value: T) => void): (() => void) => {
    const listener = (_: unknown, value: T) => callback(value);
    ipcRenderer.on(channel, listener);
    return () => ipcRenderer.removeListener(channel, listener);
};
contextBridge.exposeInMainWorld('voidlogLocal3d', {
    state: (): Promise<unknown> => ipcRenderer.invoke('local3d:state'),
    onState: (callback: (state: unknown) => void) => hear('local3d:changed', callback),
    ask: (): Promise<void> => ipcRenderer.invoke('local3d:ask'),
    setOn: (on: boolean): Promise<void> => ipcRenderer.invoke('local3d:set-on', on === true),
    pause: (paused: boolean): Promise<void> => ipcRenderer.invoke('local3d:pause', paused === true),
    gear: (classes: string[], body?: 'm' | 'f'): Promise<unknown> => ipcRenderer.invoke('local3d:gear', classes, body),
    file: (name: string): Promise<Uint8Array | null> => ipcRenderer.invoke('local3d:file', name),
    onBuilt: (callback: (classes: string[]) => void) => hear('local3d:built', callback),
    station: (id: string): Promise<unknown> => ipcRenderer.invoke('local3d:station', id),
    onStation: (callback: (station: unknown) => void) => hear('local3d:station-changed', callback),
});

// The map over the game: while the player types in one of its fields, its key is left to the text.
const textField = (el: EventTarget | null) => el instanceof HTMLElement && (el.isContentEditable || el instanceof HTMLTextAreaElement || (el instanceof HTMLInputElement && !['button', 'checkbox', 'radio', 'range', 'submit'].includes(el.type)));
window.addEventListener('focusin', (e) => textField(e.target) && ipcRenderer.send('voidlog-map:typing', true), true);
window.addEventListener('focusout', (e) => textField(e.target) && ipcRenderer.send('voidlog-map:typing', false), true);

contextBridge.exposeInMainWorld('voidlogMap', {
    // A route for the step line under the compass (electron/modules/location/route-manager.ts checks who asks and what).
    route: {
        takes: { steps: 64, bytes: 32_768, climb: true },
        set: (route: unknown, why?: unknown): void => ipcRenderer.send('voidlog-map:route-set', route, why),
        current: (): Promise<unknown> => ipcRenderer.invoke('voidlog-map:route-current'),
        onState: (callback: (state: unknown) => void): (() => void) => {
            const listener = (_: unknown, state: unknown) => callback(state);
            ipcRenderer.on('voidlog-map:route-state', listener);
            return () => void ipcRenderer.removeListener('voidlog-map:route-state', listener);
        },
    },
    ...(popOutOffered === 'main' ? { popOut: (): Promise<boolean> => ipcRenderer.invoke('voidlog-map:pop-out') } : {}),
    // in the pop-out a link to another page opens in the main window, so that the map stays
    ...(popOutOffered === 'popout' ? { isPopout: true, openInMain: (path: string): Promise<boolean> => ipcRenderer.invoke('voidlog-map:open-in-main', path) } : {}),
    onFrame: (callback: (frame: unknown) => void): (() => void) => {
        const listener = (_: unknown, frame: unknown) => callback(frame);
        ipcRenderer.on('voidlog-map:frame', listener);
        ipcRenderer.send('voidlog-map:listen', true);
        return () => {
            ipcRenderer.removeListener('voidlog-map:frame', listener);
            if (ipcRenderer.listenerCount('voidlog-map:frame') === 0) ipcRenderer.send('voidlog-map:listen', false);
        };
    }
});

/*
 * Everything below runs in the preload's own world, where the page's globals (window.electronAPI and so on) do not
 * exist: use ipcRenderer directly. A throw here stops the rest of this file (test/preload/run.cjs).
 *
 * The page's requests get the app's sign-in in the main process (main-view.ts, site-login.ts), not here.
 * Only the player's public profile is kept for the page, never a token.
 */
const keepUser = (auth: { isAuthenticated?: boolean; user?: unknown } | null | undefined) => {
    try {
        if (auth?.isAuthenticated && auth.user) {
            localStorage.setItem('auth.user', JSON.stringify(auth.user));
            localStorage.setItem('user', JSON.stringify(auth.user)); // older pages of the site
        } else if (auth && !auth.isAuthenticated) {
            for (const k of ['auth.user', 'user', 'auth.accessToken', 'auth.refreshToken', 'accessToken', 'refreshToken']) localStorage.removeItem(k);
        }
    } catch (error) {
        console.warn(`${MODULE_NAME}: Could not keep the sign-in for the page:`, error);
    }
};

ipcRenderer.on('auth-data-updated', (_e, auth) => {
    console.log(`${MODULE_NAME}: Received auth update`);
    keepUser(auth);
});

/*
 * The app says when this page's window is in the background (not the focused window, or minimised), for example
 * while the game is in front. Marked on <html data-voidlog-background> (the app's own CSS pauses CSS animations
 * then) and told as a 'voidlog:background' event ({ detail: { background } }) for the page's own code.
 */
ipcRenderer.on('voidlog:background', (_e, background: unknown) => {
    const on = background === true;
    try {
        document.documentElement?.toggleAttribute('data-voidlog-background', on);
        window.dispatchEvent(new CustomEvent('voidlog:background', { detail: { background: on } }));
    } catch (error) {
        console.warn(`${MODULE_NAME}: Could not mark the background state:`, error);
    }
});

console.log(`${MODULE_NAME}: ready`);
