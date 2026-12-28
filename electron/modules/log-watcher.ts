import chokidar from 'chokidar';
import fs from 'node:fs/promises';
import { getCurrentLogPath } from './config-manager';
import { parseLogContent, resetParserState } from './log-parser.ts'; // Ensure .ts extension
import { getMainWindow } from './window-manager';
import { endCurrentSession, startNewSession } from './session-manager.ts'; // Add .ts extension
import * as logger from './logger';
import { paced, wholeLines } from './log-pace';
import { ensureConnectedAndSendLogChunk, isConnected as isServerConnected } from './server-connection'; // Import new function
import { logIdentity, recordSent, toUpload } from './log-upload';
import { getLogUploads, setLogUploads } from './config-manager';
import { getPersistedClientId } from './auth-manager';
import { noteLogBegin, noteLogChunk } from './telemetry/telemetry-manager';
import { noteLogPartyBegin, noteLogPartyChunk } from './log-party';
import { channelsReady, getActiveChannelName, initChannels, onActiveChannelChange } from './channel-manager';
import { kitStore } from './kit-live';
import type { ChannelInfo } from './game-channels';

const MODULE_NAME = 'LogWatcher'; // Define module name for logger

// --- Module State ---

let watcher: chokidar.FSWatcher | null = null;
let lastReadSize = 0;
let isInitialReadComplete = false; // Track if the initial full read is done
// The Game.log (and Star Citizen channel) being read. Reads use these, not getCurrentLogPath(), so a
// channel switch in the middle of a read can never mix the two logs.
let watchPath = '';
let watchChannel = '';
/** Bumped whenever reading starts over; a read that began before that changes nothing. */
let generation = 0;
/** The first bytes of the log being read: a new game's log carries another time, however long it already is. */
let head = Buffer.alloc(0);
const HEAD_BYTES = 96;

function fromTheStart(): void {
    generation++;
    lastReadSize = 0;
    isInitialReadComplete = false;
    changes.stop();
    noteLogPartyBegin();
}
/** The log being read, as the server knows it (this client + this log). Empty until the log is long enough to tell. */
let uploadId = '';
/** Chunks were lost while offline: stop moving the position, so the next start sends from before the gap. */
let uploadGap = false;
let readChain: Promise<void> = Promise.resolve();
/** Reads asked for by file changes, at most one a second. */
const changes = paced(() => void _readNewLogContent(false));
let switchChain: Promise<void> = Promise.resolve();
let switchHooked = false;

// --- Helper Function ---

// Function to read new content from the log file
// Renamed to avoid conflict if imported elsewhere, made internal to this module
function _readNewLogContent(isInitialScan: boolean = false): Promise<void> {
    // Serialise reads (lastReadSize is shared state)
    const run = readChain.then(() => _readNewLogContentImpl(isInitialScan));
    readChain = run.catch(() => {});
    return run;
}

async function _readNewLogContentImpl(isInitialScan: boolean = false) {
    const win = getMainWindow();
    const gen = generation;
    const channel = watchChannel;
    // Don't proceed if the main window isn't available (e.g., during startup/shutdown)
    if (!win || win.isDestroyed()) {
        logger.debug(MODULE_NAME, "Main window not available, skipping log read.");
        return;
    }

    const logPath = watchPath;

    try {
        const fileExists = await fs.access(logPath).then(() => true).catch(() => false);
        if (gen !== generation) return;
        if (!fileExists) {
            if (lastReadSize !== 0) { // Only log/reset if we were previously reading
                 logger.warn(MODULE_NAME, `File not found at ${logPath}. Resetting read position.`);
                 win?.webContents.send('log-status', `Log file not found. Waiting...`);
                 lastReadSize = 0;
                 isInitialReadComplete = false; // Reset initial read flag
            }
            return; // Exit if file doesn't exist
        }

        const stats = await fs.stat(logPath);
        const currentSize = stats.size;
        const start = lastReadSize > 0 && currentSize !== lastReadSize ? await readHead(logPath) : null;
        if (gen !== generation) return;
        const replaced = currentSize < lastReadSize || (!!start && !start.subarray(0, head.length).equals(head));
        // Determine if this specific read operation is part of the initial file scan
        const isReadingInitialContent = lastReadSize === 0 && currentSize > 0;

        if (currentSize > lastReadSize && !replaced) {
            logger.debug(MODULE_NAME, `Log file changed. Reading from ${lastReadSize} to ${currentSize}`);
            const stream = (await fs.open(logPath)).createReadStream({ start: lastReadSize, end: currentSize - 1 });
            const parts: Buffer[] = [];
            for await (const part of stream) parts.push(part as Buffer);
            const bytes = wholeLines(Buffer.concat(parts)); // a line still being written waits for the next read
            if (!bytes.length) return;
            if (lastReadSize === 0) head = Buffer.from(bytes.subarray(0, HEAD_BYTES));
            const newContent = bytes.toString('utf8');
            const readTo = lastReadSize + bytes.length;

            if (gen !== generation) return; // a restart / channel switch happened while reading
            if (newContent) {
                win?.webContents.send('log-update', newContent); // Send raw content
                if (lastReadSize === 0) noteLogBegin(logPath, channel); // new / replaced Game.log: start a new diff session
                noteLogChunk(newContent); // telemetry hints + Game.log diff
                if (lastReadSize === 0) noteLogPartyBegin();
                noteLogPartyChunk(newContent); // who is in the party, for the overlay (stays on this PC)

                // Determine silent mode:
                // - Silent if it's the initial scan AND we haven't completed the first full read yet.
                // - Not silent for subsequent changes after the initial read is done.
                const silentMode = isInitialScan && !isInitialReadComplete;
                logger.debug(MODULE_NAME, `Parsing content. Initial Scan: ${isInitialScan}, Initial Read Complete: ${isInitialReadComplete}, Silent Mode: ${silentMode}`);
                await parseLogContent(newContent, silentMode); // Call local parser

                // Send the raw chunk to the server if connected
                // Attempt to send log chunk, ensuring connection is attempted if needed
                // After a restart only the part the server does not have yet.
                if (isReadingInitialContent) {
                    uploadId = uploadIdOf(bytes);
                    uploadGap = false;
                } else if (!uploadId) {
                    uploadId = uploadIdOf(await readHead(logPath));
                }
                const upload = isReadingInitialContent ? toUpload(bytes, getLogUploads()[logPath], uploadId) : newContent;
                const id = uploadId;
                const sentTo = readTo;
                const onSent = () => {
                    if (id && id === uploadId && !uploadGap) setLogUploads(recordSent(getLogUploads(), logPath, id, sentTo));
                };
                if (upload) ensureConnectedAndSendLogChunk(upload, channel, { onSent, onDropped: () => { uploadGap = true; } });

                if (isReadingInitialContent) {
                    win?.webContents.send('log-status', `Monitoring started. Loaded initial content (${readTo} bytes).`);
                    isInitialReadComplete = true; // Mark initial read as complete *after* parsing
                    logger.info(MODULE_NAME, "Initial read complete.");
                } else {
                     // Optional: Send status for incremental updates?
                     // win?.webContents.send('log-status', `Log updated (+${newContent.length} bytes).`);
                }
            }
            if (gen !== generation) return; // started over while this was being parsed
            lastReadSize = readTo; // Update read position *after* successful read/parse

        } else if (replaced) {
            // Truncated, or another log under the same name
            logger.warn(MODULE_NAME, 'Log file was replaced, reading it from the start.');
            lastReadSize = 0;
            isInitialReadComplete = false; // Reset initial read flag
            win?.webContents.send('log-reset'); // Notify renderer to clear display
            win?.webContents.send('log-status', 'Log file truncated or replaced. Reading from start.');
            await _readNewLogContentImpl(true); // Re-read from start, treat as initial scan

        } else if (isReadingInitialContent && currentSize === 0) {
            // Initial read, file exists but is empty
            win?.webContents.send('log-status', `Monitoring started. File exists but is empty.`);
            isInitialReadComplete = true; // Mark initial read as complete
             logger.info(MODULE_NAME, "Initial read complete (file empty).");
        }
        // If currentSize === lastReadSize and not initial read, do nothing.

    } catch (error: any) {
        logger.error(MODULE_NAME, 'Error reading log file stats or content:', error);
        // Avoid spamming errors if file is temporarily inaccessible
        if (error.code !== 'ENOENT') { // ENOENT is handled above
             win?.webContents.send('log-status', `Error reading file: ${error.message}`);
        }
        // Consider resetting lastReadSize on certain errors?
        // lastReadSize = 0;
        // isInitialReadComplete = false;
    }
}


/** This client's copy of this log: another account or another log starts from the beginning. */
function uploadIdOf(head: Buffer): string {
    const log = logIdentity(head);
    return log ? `${getPersistedClientId() ?? ''}:${log}` : '';
}

async function readHead(logPath: string): Promise<Buffer> {
    const fh = await fs.open(logPath, 'r');
    try {
        const { buffer, bytesRead } = await fh.read(Buffer.alloc(1024), 0, 1024, 0);
        return buffer.subarray(0, bytesRead);
    } finally {
        await fh.close();
    }
}

// --- Public Functions ---

export async function startWatchingLogFile() {
    if (!switchHooked) {
        switchHooked = true;
        onActiveChannelChange(switchChannel);
    }
    if (!channelsReady()) await initChannels();
    await readChain; // let a read in flight finish before the position is reset
    // The old watcher goes first: nothing may ask for a read between the reset and the new log.
    if (watcher) {
        logger.info(MODULE_NAME, 'Closing previous watcher...');
        await watcher.close();
        watcher = null;
    }
    fromTheStart();
    watchPath = getCurrentLogPath();
    watchChannel = getActiveChannelName();
    const logPath = watchPath;
    const win = getMainWindow();

    logger.info(MODULE_NAME, `Attempting to watch: ${logPath} (channel ${watchChannel})`);
    win?.webContents.send('log-status', `Attempting to watch: ${logPath}`);

    // End current session before starting new watch/read
    await endCurrentSession();

    void kitStore.follow(logPath); // on its own timer, from the log's start

    // Start a new session *before* initial read
    startNewSession();

    let fileExistsInitially = false;
    try {
        await fs.access(logPath);
        fileExistsInitially = true;
        logger.info(MODULE_NAME, `File found. Initializing watcher for: ${logPath}`);
        win?.webContents.send('log-status', `File found. Initializing watcher...`);
    } catch (error) {
        logger.warn(MODULE_NAME, `Initial check failed: File not found at ${logPath}. Watcher will wait for file creation.`);
        win?.webContents.send('log-status', `Log file not found. Waiting for file...`);
    }

    watcher = chokidar.watch(logPath, {
        persistent: true,
        ignoreInitial: true, // We handle the initial read manually
        // Polling is often necessary on Windows for network drives or certain scenarios
        usePolling: process.platform === 'win32',
        interval: 300, // Base polling interval
        binaryInterval: 500 // Interval for binary files (if needed, though log is text)
    });

    watcher.on('add', async (path) => {
        logger.info(MODULE_NAME, `Log file added: ${path}`);
        win?.webContents.send('log-status', `Log file created/found: ${path}. Reading content...`);
        fromTheStart();
        await _readNewLogContent(true); // Treat add event as part of initial scan
    });

    watcher.on('change', async (path) => {
        // console.log(`[LogWatcher] Log file changed: ${path}`); // Can be noisy
        changes.poke(); // Subsequent changes are not initial scan
    });

    watcher.on('error', (error) => {
        logger.error(MODULE_NAME, `Watcher error: ${error}`);
        win?.webContents.send('log-status', `Watcher error: ${error.message}`);
        // Consider stopping/restarting the watcher on certain errors
    });

    // Perform initial read if the file existed when watcher started
    if (fileExistsInitially) {
        logger.info(MODULE_NAME, "Performing initial read for existing file...");
        await _readNewLogContent(true); // Treat as initial scan
    } else {
        // If file didn't exist, initial read is technically complete (as there's nothing to read)
        isInitialReadComplete = true;
         logger.info(MODULE_NAME, "Initial read complete (file did not exist at start).");
    }
}

export async function stopWatchingLogFile() {
    if (watcher) {
        logger.info(MODULE_NAME, 'Stopping file watcher...');
        await watcher.close();
        watcher = null;
        logger.info(MODULE_NAME, 'File watcher stopped.');
    }
    // Also end the session when explicitly stopping the watcher
    fromTheStart();
    kitStore.stop();
    await endCurrentSession();
    lastReadSize = 0; // Reset size
    isInitialReadComplete = false;
}

// Function to trigger a rescan (used by debug/IPC)
export async function rescanLogFile() {
     logger.info(MODULE_NAME, 'Rescanning log file from beginning...');
     const win = getMainWindow();

     // 1. Stop existing watcher temporarily
     if (watcher) {
         await watcher.close();
         watcher = null;
     }

     // 2. Reset state
     fromTheStart();

     // 3. End current session and start a new one
     await endCurrentSession();
     startNewSession(); // Start new session for the rescan

     // 4. Notify renderer
     win?.webContents.send('log-reset'); // Clear display
     win?.webContents.send('log-status', 'Rescanning log file from beginning...');

     // 5. Perform the full read (treat as initial scan, non-silent)
     const logPath = watchPath || getCurrentLogPath();
     try {
         const fileExists = await fs.access(logPath).then(() => true).catch(() => false);
         if (fileExists) {
             // A half-written last line is left for the next read.
             const bytes = wholeLines(await fs.readFile(logPath));
             const content = bytes.toString('utf8');
             head = Buffer.from(bytes.subarray(0, HEAD_BYTES));
             if (content) {
                 noteLogBegin(logPath, watchChannel || getActiveChannelName());
                 noteLogChunk(content);
                 noteLogPartyBegin();
                 noteLogPartyChunk(content);
                 // Parse with silentMode = false to process all events from the full file
                 await parseLogContent(content, false);
                 lastReadSize = bytes.length;
             } else {
                  lastReadSize = 0; // File exists but is empty
             }
             win?.webContents.send('log-status', `Rescan complete. Processed ${lastReadSize} bytes.`);
         } else {
             lastReadSize = 0;
             win?.webContents.send('log-status', 'Rescan complete. Log file not found.');
         }
         isInitialReadComplete = true; // Mark initial read complete after rescan
     } catch (error: any) {
         logger.error(MODULE_NAME, 'Error during log rescan:', error);
         win?.webContents.send('log-status', `Rescan failed: ${error.message}`);
         lastReadSize = 0; // Reset on error
         isInitialReadComplete = false;
     }

     // 6. Restart the watcher to catch subsequent changes
     await startWatchingLogFile(); // This will re-initialize the watcher
}

/**
 * The game root (or single-file path) changed in settings: re-pick the active channel and start
 * watching its Game.log from the beginning.
 */
export async function applyGameRootChange() {
    await initChannels({ reset: true });
    await readChain; // a read in flight ends first: the rest of the old log belongs to the old memory
    resetParserState();
    getMainWindow()?.webContents.send('log-reset');
    await startWatchingLogFile();
}

/**
 * The game moved to another channel (its Game.log is the one being written now). Same as a new
 * Game.log: fresh parser state, fresh session, read the new log from its start. Serialised so two
 * quick switches never overlap.
 */
function switchChannel(c: ChannelInfo, prev: string | null) {
    switchChain = switchChain.then(async () => {
        logger.info(MODULE_NAME, `Star Citizen channel changed ${prev ?? '(none)'} -> ${c.name}; watching ${c.logPath}`);
        await readChain;
        resetParserState();
        const win = getMainWindow();
        win?.webContents.send('log-reset');
        win?.webContents.send('log-status', `Star Citizen channel: ${c.name}. Reading ${c.logPath}`);
        win?.webContents.send('channels-changed');
        await startWatchingLogFile();
    }).catch((err) => logger.error(MODULE_NAME, 'Channel switch failed:', err));
}
