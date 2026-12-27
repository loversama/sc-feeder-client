import { safeStorage } from 'electron';
import Store from './settings-store';
import { v4 as uuidv4 } from 'uuid';
import * as logger from './logger';
import { keptClientId } from './client-id';

const MODULE_NAME = 'SecureClientIdManager';

// Storage keys
const SAFE_STORAGE_KEY = 'secure_client_id';
const ELECTRON_STORE_KEY = 'clientId';
/** Written by older versions, whose check could never match. */
const OLD_CHECK_KEY = 'clientId_checksum';

/** Keeps the app's install number (client-id.ts). */
export class SecureClientIdManager {
    private static instance: SecureClientIdManager | null = null;
    private memoryCache: string | null = null;
    private store = new Store({ name: 'auth-state' });

    public static getInstance(): SecureClientIdManager {
        return (SecureClientIdManager.instance ??= new SecureClientIdManager());
    }

    public async getClientId(): Promise<string> {
        if (this.memoryCache) return this.memoryCache;
        try {
            this.memoryCache = keptClientId({
                readSecure: () => {
                    const kept = this.store.get(SAFE_STORAGE_KEY) as number[] | undefined;
                    return kept && safeStorage.isEncryptionAvailable() ? safeStorage.decryptString(Buffer.from(kept)) : null;
                },
                writeSecure: (id) => {
                    if (safeStorage.isEncryptionAvailable()) this.store.set(SAFE_STORAGE_KEY, Array.from(safeStorage.encryptString(id)));
                },
                readPlain: () => (this.store.get(ELECTRON_STORE_KEY) as string | undefined) ?? null,
                writePlain: (id) => this.store.set(ELECTRON_STORE_KEY, id),
                make: () => uuidv4(),
                warn: (what) => logger.warn(MODULE_NAME, what),
            });
            if (this.store.get(OLD_CHECK_KEY) !== undefined) this.store.delete(OLD_CHECK_KEY);
        } catch (error) {
            logger.error(MODULE_NAME, 'Failed to keep the client ID:', error);
            this.memoryCache ??= uuidv4();
        }
        return this.memoryCache;
    }

    public async getStorageStatus(): Promise<{ hasSecureStorage: boolean; hasElectronStore: boolean; isEncryptionAvailable: boolean }> {
        return {
            hasSecureStorage: !!this.store.get(SAFE_STORAGE_KEY),
            hasElectronStore: !!this.store.get(ELECTRON_STORE_KEY),
            isEncryptionAvailable: safeStorage.isEncryptionAvailable(),
        };
    }
}

// Export a convenience function for backward compatibility
export async function getSecureClientId(): Promise<string> {
    return SecureClientIdManager.getInstance().getClientId();
}
