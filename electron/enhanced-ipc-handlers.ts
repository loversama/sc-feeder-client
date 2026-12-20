import { ipcMain, BrowserWindow } from 'electron';
import * as logger from './modules/logger';
import { getCurrentAuthTokens, getAuthStatus, storeTokens, refreshToken, getFreshAccessToken } from './modules/auth-manager';
import { 
    createEmbeddedWebContentManager, 
    getEmbeddedWebContentManager, 
    closeEmbeddedWebContentManager 
} from './modules/embedded-webcontents-manager';
import { getMainWindow, getWebContentWindow } from './modules/window-manager';
import { getMainViewState, getSiteContents, noteSiteSignIn, openMainView, registerMainViewIpc } from './modules/main-view';
import { registerMapWindowIpc } from './modules/map-window';
import { isMainSection, type MainSection } from '../shared/main-view';
import { pageMayHaveSignIn, senderIsOwnPage, senderMayHaveSignIn } from './modules/site-guard';

const MODULE_NAME = 'EnhancedIPCHandlers';

export function registerEnhancedIPCHandlers(): void {
    logger.info(MODULE_NAME, 'Registering enhanced IPC handlers for WebContentsView architecture');

    // --- Authentication Handlers ---

    // Get authentication data (simplified from complex webview chain)
    ipcMain.handle('enhanced-auth:get-data', async (event) => {
        if (!senderMayHaveSignIn(event)) return { accessToken: null, refreshToken: null, user: null, isAuthenticated: false };
        try {
            const currentTokens = getCurrentAuthTokens();
            const authStatus = getAuthStatus();
            
            const authData = {
                accessToken: currentTokens?.accessToken || null,
                refreshToken: null, // the app alone renews the login
                user: currentTokens?.user || null,
                isAuthenticated: authStatus.isAuthenticated
            };

            logger.debug(MODULE_NAME, 'Returning auth data:', { 
                hasAccessToken: !!authData.accessToken, 
                isAuthenticated: authData.isAuthenticated 
            });

            return authData;
        } catch (error) {
            logger.error(MODULE_NAME, 'Failed to get auth data:', error instanceof Error ? error.message : 'Unknown error');
            return {
                accessToken: null,
                refreshToken: null,
                user: null,
                isAuthenticated: false
            };
        }
    });

    // Update tokens from web content (simplified)
    ipcMain.handle('enhanced-auth:update-tokens', async (event, tokens: {
        accessToken: string;
        refreshToken: string;
        user?: any;
    }) => {
        if (!senderMayHaveSignIn(event)) return false;
        try {
            logger.info(MODULE_NAME, 'Updating tokens from web content');
            
            const result = await storeTokens(tokens);
            
            if (result.success) {
                noteSiteSignIn();
                // Broadcast to all WebContentsView windows
                await broadcastAuthUpdate({
                    accessToken: tokens.accessToken,
                    refreshToken: null,
                    user: tokens.user,
                    isAuthenticated: true
                });

                // Refresh authentication in embedded WebContentsView manager
                const manager = getEmbeddedWebContentManager();
                if (manager) {
                    await manager.refreshAuthentication();
                }

                logger.info(MODULE_NAME, 'Tokens updated successfully');
            }
            
            return result.success;
        } catch (error) {
            logger.error(MODULE_NAME, 'Failed to update tokens:', error instanceof Error ? error.message : 'Unknown error');
            return false;
        }
    });

    // Token refresh
    ipcMain.handle('enhanced-auth:refresh', async (event) => {
        if (!senderMayHaveSignIn(event)) return false;
        try {
            logger.info(MODULE_NAME, 'Refreshing authentication tokens');
            
            // One of our own windows may insist; the website gets a renewal only when the token is about to run out.
            const refreshResult = senderIsOwnPage(event) ? await refreshToken() : await getFreshAccessToken();
            
            if (refreshResult) {
                const currentTokens = getCurrentAuthTokens();
                
                // Broadcast updated tokens
                await broadcastAuthUpdate({
                    accessToken: currentTokens?.accessToken || null,
                    refreshToken: null, // the app alone renews the login
                    user: currentTokens?.user || null,
                    isAuthenticated: !!currentTokens?.accessToken
                });

                // Refresh authentication in embedded WebContentsView manager
                const manager = getEmbeddedWebContentManager();
                if (manager) {
                    await manager.refreshAuthentication();
                }

                logger.info(MODULE_NAME, 'Token refresh successful');
                return true;
            }
            
            logger.warn(MODULE_NAME, 'Token refresh failed');
            return false;
        } catch (error) {
            logger.error(MODULE_NAME, 'Failed to refresh tokens:', error instanceof Error ? error.message : 'Unknown error');
            return false;
        }
    });

    // --- Navigation Handlers ---

    // NOTE: Enhanced navigation handler removed to avoid conflict with navigation controller

    // --- Window Control Handlers ---

    // Window close
    ipcMain.on('enhanced-window:close', async (event) => {
        try {
            // Try to close the WebContentPage window first
            const senderWindow = BrowserWindow.fromWebContents(event.sender);
            if (senderWindow && senderWindow.getTitle().includes('Web Content')) {
                logger.info(MODULE_NAME, 'Closing WebContentPage window');
                senderWindow.close();
                return;
            }
            
            // If no WebContentPage window, check for any web content windows
            const allWindows = BrowserWindow.getAllWindows();
            const webContentWindow = allWindows.find(win => 
                win.getTitle().includes('Web Content') && 
                !win.isDestroyed()
            );
            
            if (webContentWindow) {
                logger.info(MODULE_NAME, 'Found and closing web content window');
                webContentWindow.close();
                return;
            }
            
            logger.warn(MODULE_NAME, 'No web content window found to close');
        } catch (error) {
            logger.error(MODULE_NAME, 'Failed to close window:', error instanceof Error ? error.message : 'Unknown error');
        }
    });

    // Window minimize
    ipcMain.on('enhanced-window:minimize', (event) => {
        try {
            const mainWindow = getMainWindow();
            if (mainWindow) {
                mainWindow.minimize();
                logger.info(MODULE_NAME, 'Main window minimize requested');
            }
        } catch (error) {
            logger.error(MODULE_NAME, 'Failed to minimize window:', error instanceof Error ? error.message : 'Unknown error');
        }
    });

    // Window maximize/restore
    ipcMain.on('enhanced-window:maximize', (event) => {
        try {
            const mainWindow = getMainWindow();
            if (mainWindow) {
                if (mainWindow.isMaximized()) {
                    mainWindow.unmaximize();
                } else {
                    mainWindow.maximize();
                }
                logger.info(MODULE_NAME, 'Main window maximize/restore requested');
            }
        } catch (error) {
            logger.error(MODULE_NAME, 'Failed to maximize/restore window:', error instanceof Error ? error.message : 'Unknown error');
        }
    });

    // --- Enhanced Window Management ---

    // Open a section of the main window (feed icons, menus). The view itself lives in modules/main-view.ts.
    const open = (section: unknown) => {
        const target: MainSection = isMainSection(section) ? section : 'profile';
        const success = openMainView(target);
        return { success, architecture: 'webcontentsview', section: target, timestamp: new Date().toISOString(), ...(success ? {} : { error: 'The window could not be opened' }) };
    };
    ipcMain.handle('enhanced-window:attach-to-existing', (_event, section) => open(section));

    // Close WebContentPage window (previously embedded overlay)
    ipcMain.handle('enhanced-window:close-window', async () => {
        try {
            // Find and close the WebContentPage window
            const allWindows = BrowserWindow.getAllWindows();
            const webContentWindow = allWindows.find(win => 
                win.getTitle().includes('Web Content') && 
                !win.isDestroyed()
            );
            
            if (webContentWindow) {
                logger.info(MODULE_NAME, 'Closing WebContentPage window');
                webContentWindow.close();
                return true;
            } else {
                logger.warn(MODULE_NAME, 'No WebContentPage window found to close');
                return false;
            }
        } catch (error) {
            logger.error(MODULE_NAME, 'Failed to close WebContentPage window:', error);
            return false;
        }
    });

    // Is the main window open, and on which section
    ipcMain.handle('enhanced-window:get-status', () => {
        const isOpen = !!getWebContentWindow();
        return { isOpen, activeSection: isOpen ? getMainViewState().section : null, architecture: 'webcontentsview', authenticationEnabled: true, timestamp: new Date().toISOString() };
    });

    ipcMain.handle('web-content:navigate-to-section', (_event, section) => open(section));

    // Update authentication tokens in WebContentsView
    ipcMain.handle('web-content:update-auth-tokens', async (event, tokens: { accessToken?: string; refreshToken?: string; user?: any }) => {
        if (!senderMayHaveSignIn(event)) return { success: false, error: 'Not allowed from this page' };
        try {
            logger.info(MODULE_NAME, 'Updating auth tokens in WebContentsView');
            
            // Update tokens in auth manager
            if (tokens && tokens.accessToken && tokens.refreshToken) {
                await storeTokens({
                    accessToken: tokens.accessToken,
                    refreshToken: tokens.refreshToken,
                    user: tokens.user || null
                });
            }
            
            // Update embedded manager if it exists
            const manager = getEmbeddedWebContentManager();
            if (manager) {
                await manager.refreshAuthentication();
            }
            
            // Update any existing WebContentsViews
            getSiteContents()?.send('auth-data-updated', { ...tokens, refreshToken: null });
            
            // Broadcast to all windows
            const currentAuth = await getCurrentAuthTokens();
            if (currentAuth) {
                await broadcastAuthUpdate({
                    accessToken: currentAuth.accessToken || null,
                    refreshToken: null,
                    user: currentAuth.user || null,
                    isAuthenticated: !!(currentAuth.accessToken && currentAuth.user)
                });
            }
            
            return {
                success: true,
                message: 'Auth tokens updated successfully'
            };
        } catch (error) {
            logger.error(MODULE_NAME, 'Failed to update auth tokens:', error);
            return {
                success: false,
                error: error instanceof Error ? error.message : 'Unknown error'
            };
        }
    });

    // Set WebContentsView architecture preference (legacy - always returns true now)
    ipcMain.handle('web-content:set-architecture', async (event, useWebContentsView: boolean) => {
        try {
            logger.info(MODULE_NAME, `Architecture preference set to: ${useWebContentsView ? 'WebContentsView' : 'BrowserWindow'}`);
            
            // In the new architecture, we always use WebContentsView
            // This handler exists for backwards compatibility
            
            return {
                success: true,
                architecture: 'webcontentsview',
                message: 'Architecture is fixed to WebContentsView in current implementation'
            };
        } catch (error) {
            logger.error(MODULE_NAME, 'Failed to set architecture:', error);
            return {
                success: false,
                error: error instanceof Error ? error.message : 'Unknown error'
            };
        }
    });

    // Get current architecture being used
    ipcMain.handle('web-content:get-architecture', async () => {
        try {
            // Check if embedded manager exists
            const manager = getEmbeddedWebContentManager();
            const hasManager = !!manager;
            
            // Check for any WebContentsViews
            const hasWebContentsViews = !!getSiteContents();
            
            return {
                current: 'webcontentsview',
                isWebContentsViewAvailable: true,
                hasEmbeddedManager: hasManager,
                hasAttachedViews: hasWebContentsViews,
                architecture: hasManager ? 'embedded-webcontentsview' : 'attached-webcontentsview'
            };
        } catch (error) {
            logger.error(MODULE_NAME, 'Failed to get architecture:', error);
            return {
                current: 'unknown',
                isWebContentsViewAvailable: false,
                error: error instanceof Error ? error.message : 'Unknown error'
            };
        }
    });

    // --- Config Management Handlers ---

    // Get event filter preference
    ipcMain.handle('config:get-event-filter', async () => {
        try {
            const { getEventFilter } = await import('./modules/config-manager');
            const filter = getEventFilter();
            logger.debug(MODULE_NAME, `Retrieved event filter preference: ${filter}`);
            return filter;
        } catch (error) {
            logger.error(MODULE_NAME, 'Failed to get event filter preference:', error);
            return 'all'; // Default fallback
        }
    });

    // Set event filter preference
    ipcMain.handle('config:set-event-filter', async (event, filter: 'all' | 'local') => {
        try {
            const { setEventFilter } = await import('./modules/config-manager');
            setEventFilter(filter);
            logger.info(MODULE_NAME, `Set event filter preference to: ${filter}`);
            return { success: true };
        } catch (error) {
            logger.error(MODULE_NAME, 'Failed to set event filter preference:', error);
            return { success: false, error: error instanceof Error ? error.message : 'Unknown error' };
        }
    });

    // Get discovered event categories
    ipcMain.handle('config:get-discovered-categories', async () => {
        try {
            const { getDiscoveredCategories } = await import('./modules/config-manager');
            const categories = getDiscoveredCategories();
            logger.debug(MODULE_NAME, `Retrieved ${Object.keys(categories).length} discovered categories`);
            return categories;
        } catch (error) {
            logger.error(MODULE_NAME, 'Failed to get discovered categories:', error);
            return {}; // Default fallback
        }
    });

    // Get selected category filters
    ipcMain.handle('config:get-selected-category-filters', async () => {
        try {
            const { getSelectedCategoryFilters } = await import('./modules/config-manager');
            const filters = getSelectedCategoryFilters();
            logger.debug(MODULE_NAME, `Retrieved ${filters.length} selected category filters`);
            return filters;
        } catch (error) {
            logger.error(MODULE_NAME, 'Failed to get selected category filters:', error);
            return []; // Default fallback
        }
    });

    // Set selected category filters
    ipcMain.handle('config:set-selected-category-filters', async (event, categoryIds: string[]) => {
        try {
            const { setSelectedCategoryFilters } = await import('./modules/config-manager');
            setSelectedCategoryFilters(categoryIds);
            logger.info(MODULE_NAME, `Set ${categoryIds.length} selected category filters`);
            return { success: true };
        } catch (error) {
            logger.error(MODULE_NAME, 'Failed to set selected category filters:', error);
            return { success: false, error: error instanceof Error ? error.message : 'Unknown error' };
        }
    });

    // Toggle a category filter
    ipcMain.handle('config:toggle-category-filter', async (event, categoryId: string) => {
        try {
            const { toggleCategoryFilter } = await import('./modules/config-manager');
            toggleCategoryFilter(categoryId);
            logger.info(MODULE_NAME, `Toggled category filter: ${categoryId}`);
            return { success: true };
        } catch (error) {
            logger.error(MODULE_NAME, 'Failed to toggle category filter:', error);
            return { success: false, error: error instanceof Error ? error.message : 'Unknown error' };
        }
    });

    // --- Search API Handlers ---

    // Proxy search API calls through Electron main process (bypasses CORS)
    ipcMain.handle('search-api:query', async (event, query: string) => {
        try {
            logger.info(MODULE_NAME, `Search API request for query: "${query}"`);
            
            // Determine API base URL - default to production
            const isDevelopment = process.env.NODE_ENV === 'development';
            const apiBaseUrl = isDevelopment ? 'http://localhost:5324' : 'https://api.voidlog.gg';
            
            // Get authentication token
            const currentTokens = getCurrentAuthTokens();
            const headers: Record<string, string> = {
                'Content-Type': 'application/json'
            };
            
            if (currentTokens?.accessToken) {
                headers['Authorization'] = `Bearer ${currentTokens.accessToken}`;
                logger.debug(MODULE_NAME, 'Adding authentication header to search request');
            }
            
            // Make the API call from main process (no CORS restrictions)
            const url = `${apiBaseUrl}/api/search?term=${encodeURIComponent(query)}`;
            logger.debug(MODULE_NAME, `Making search API call to: ${url}`);
            
            const response = await fetch(url, {
                method: 'GET',
                headers
            });
            
            if (!response.ok) {
                throw new Error(`Search API failed: ${response.status} ${response.statusText}`);
            }
            
            const data = await response.json();
            logger.info(MODULE_NAME, `Search API returned ${Array.isArray(data) ? data.length : 0} results`);
            
            return {
                success: true,
                data: data
            };
        } catch (error) {
            logger.error(MODULE_NAME, 'Search API call failed:', error);
            return {
                success: false,
                error: error instanceof Error ? error.message : 'Unknown search error'
            };
        }
    });

    // --- DOM Bridge Handlers ---

    // Execute JavaScript in WebContentsView
    ipcMain.handle('enhanced-webcontents:execute-js', async (event, jsCode: string) => {
        if (!senderIsOwnPage(event)) return { success: false, error: 'Not allowed from this page' };
        try {
            const contents = getSiteContents();
            if (contents) {
                const result = await contents.executeJavaScript(jsCode);
                logger.debug(MODULE_NAME, 'JavaScript executed in WebContentsView successfully');
                return { success: true, result };
            } else {
                logger.warn(MODULE_NAME, 'No WebContentsView found for JavaScript execution');
                return { success: false, error: 'WebContentsView not found' };
            }
        } catch (error) {
            logger.error(MODULE_NAME, 'Failed to execute JavaScript in WebContentsView:', error);
            return { 
                success: false, 
                error: error instanceof Error ? error.message : 'Unknown error' 
            };
        }
    });

    // Navigate to search page with query parameters (Deprecated - use search overlay instead)
    ipcMain.handle('enhanced-webcontents:navigate-to-search', async (event, query: string) => {
        try {
            logger.warn(MODULE_NAME, 'navigateToSearchPage is deprecated - use search overlay instead');
            return { success: false, error: 'Direct search navigation is no longer supported - use the search overlay' };
        } catch (error) {
            logger.error(MODULE_NAME, 'Failed to navigate to search page:', error);
            return { 
                success: false, 
                error: error instanceof Error ? error.message : 'Unknown error' 
            };
        }
    });

    // --- Diagnostic and Debug Handlers ---

    // Get enhanced diagnostic information
    ipcMain.handle('enhanced-diagnostics:get-info', async () => {
        try {
            const manager = getEmbeddedWebContentManager();
            const currentTokens = getCurrentAuthTokens();
            const authStatus = getAuthStatus();

            return {
                architecture: {
                    type: 'embedded-webcontentsview',
                    available: true,
                    active: !!manager
                },
                authentication: {
                    isAuthenticated: authStatus.isAuthenticated,
                    hasAccessToken: !!currentTokens?.accessToken,
                    hasRefreshToken: !!currentTokens?.refreshToken,
                    hasUserData: !!currentTokens?.user
                },
                window: {
                    isOpen: manager?.isOverlayVisible() || false,
                    currentSection: manager?.getCurrentSection() || null
                },
                capabilities: {
                    cookieInjection: true,
                    requestInterception: true,
                    sessionManagement: true,
                    directIPC: true
                },
                timestamp: new Date().toISOString()
            };
        } catch (error) {
            logger.error(MODULE_NAME, 'Failed to get diagnostic info:', error);
            return {
                architecture: { type: 'unknown', available: false, active: false },
                authentication: { isAuthenticated: false, hasAccessToken: false, hasRefreshToken: false, hasUserData: false },
                window: { isOpen: false, currentSection: null },
                capabilities: { cookieInjection: false, requestInterception: false, sessionManagement: false, directIPC: false },
                error: error instanceof Error ? error.message : 'Unknown error',
                timestamp: new Date().toISOString()
            };
        }
    });

    // Force authentication refresh
    ipcMain.handle('enhanced-diagnostics:refresh-auth', async () => {
        try {
            logger.info(MODULE_NAME, 'Force refreshing authentication');
            
            const manager = getEmbeddedWebContentManager();
            if (manager) {
                await manager.refreshAuthentication();
                return { success: true, message: 'Authentication refreshed' };
            } else {
                return { success: false, message: 'Embedded WebContentsView manager not found' };
            }
        } catch (error) {
            logger.error(MODULE_NAME, 'Failed to force refresh authentication:', error);
            return { success: false, message: error instanceof Error ? error.message : 'Unknown error' };
        }
    });

    registerMainViewIpc();
    registerMapWindowIpc();

    logger.info(MODULE_NAME, 'Enhanced IPC handlers registered successfully');
}

// Helper function to broadcast auth updates to all windows
async function broadcastAuthUpdate(authData: {
    accessToken: string | null;
    refreshToken: string | null;
    user: any | null;
    isAuthenticated: boolean;
}): Promise<void> {
    try {
        // Broadcast to all BrowserWindows
        BrowserWindow.getAllWindows().forEach(window => {
            if (window.webContents && pageMayHaveSignIn(window.webContents)) {
                window.webContents.send('auth-data-updated', authData);
            }
        });

        // Also update embedded WebContentsView manager specifically
        const manager = getEmbeddedWebContentManager();
        if (manager) {
            // The manager will handle auth updates internally
            await manager.refreshAuthentication();
        }

        logger.debug(MODULE_NAME, 'Broadcasted auth update to all windows');
    } catch (error) {
        logger.error(MODULE_NAME, 'Failed to broadcast auth update:', error);
    }
}
