import { isShipClass } from '../../shared/ship-ids';
import { shipLabel, shipWords, type KillWordsData } from '../../shared/kill-words';
import { KillEvent, ProfileData } from '../../shared/types';
import { withoutPlaceholder } from '../../shared/placeholder.ts';
import { store, getFeedMode, getLastLoggedInUser } from './config-manager'; // Import necessary config functions
import { fetchRsiProfileData, defaultProfileData } from './rsi-scraper';
import { showNotification } from './notification-manager';
// import { sendKillToApi, LogMode } from './api-client.ts'; // Removed API client dependency
import { logKillToCsv } from './csv-logger.ts'; // Add .ts
import { getMainWindow } from './window-manager';
import { getCurrentUsername, resetParserState } from './log-parser.ts'; // To check involvement - Added .ts
import * as logger from './logger'; // Import the logger utility
import { getEntityName } from './definitionsService'; // Import for readable names
import { getEventStore as getEventStoreInstance, type EventStore } from './event-store';
import { getOrInitializeEventStore, getInitializedEventStore } from './event-store-manager';
import { pushDebugEvent } from './telemetry/debug-bus';
import { ShipHistory } from './telemetry/ship-history';
import { deathLabel, isCombatEvent, justHappened } from '../../shared/feed-events';

const MODULE_NAME = 'EventProcessor'; // Define module name for logger

// --- Module State (Migrated to EventStore) ---

// Legacy arrays - maintained for compatibility but now backed by EventStore
const killEvents: KillEvent[] = []; // Player-involved events (legacy)
const globalKillEvents: KillEvent[] = []; // All events (legacy)
const MAX_KILL_EVENTS = 25; // Maximum number of kill events to store per array (legacy, reduced for testing)

// EventStore instance
let eventStore: EventStore;

// When true, events are stored in the database but not pushed to the renderer live feed
let suppressRendererUpdates = false;

export function setSuppressRendererUpdates(suppress: boolean): void {
    suppressRendererUpdates = suppress;
    if (eventStore) {
        eventStore.setSuppressRendererUpdates(suppress);
    }
}

// --- Helper Functions ---

/**
 * Initialize the EventStore
 */
export async function initializeEventProcessor(): Promise<void> {
    try {
        logger.info(MODULE_NAME, 'Initializing EventProcessor with EventStore...');
        
        logger.debug(MODULE_NAME, 'Getting EventStore instance...');
        eventStore = getEventStoreInstance();
        logger.debug(MODULE_NAME, 'EventStore instance obtained');
        
        logger.debug(MODULE_NAME, 'Initializing EventStore...');
        await eventStore.initialize();
        logger.debug(MODULE_NAME, 'EventStore initialization completed');
        
        // Set up event listeners for UI updates
        logger.debug(MODULE_NAME, 'Setting up EventStore event listeners...');
        eventStore.on('events-updated', (events: KillEvent[]) => {
            // Update legacy arrays for compatibility
            globalKillEvents.length = 0;
            globalKillEvents.push(...events);
            
            killEvents.length = 0;
            const playerEvents = events.filter(e => e.isPlayerInvolved);
            killEvents.push(...playerEvents);
            
            logger.debug(MODULE_NAME, `Updated legacy arrays: ${events.length} total, ${playerEvents.length} player events`);
        });
        logger.debug(MODULE_NAME, 'Event listeners set up successfully');
        
        logger.info(MODULE_NAME, 'EventProcessor initialized successfully');
    } catch (error) {
        logger.error(MODULE_NAME, 'Failed to initialize EventProcessor:', error);
        logger.error(MODULE_NAME, 'Initialization error details:', {
            message: error instanceof Error ? error.message : 'Unknown error',
            stack: error instanceof Error ? error.stack : undefined,
            eventStoreExists: eventStore ? 'yes' : 'no'
        });
        throw error;
    }
}

// Helper to add/update an event using the new EventStore
export async function addOrUpdateEvent(event: KillEvent, source: 'local' | 'server' | 'merged' = 'local', options: { silent?: boolean } = {}): Promise<{ isNew: boolean, wasPlayerInvolved: boolean, event?: KillEvent }> {
    const clean = withoutPlaceholder(event); // the game's placeholder is never shown, from the server either
    if (!clean) return { isNew: false, wasPlayerInvolved: false };
    event = clean;
    if (!eventStore) {
        logger.warn(MODULE_NAME, 'EventStore not initialized, using legacy behavior');
        return addOrUpdateEventLegacy(event);
    }

    try {
        const result = await eventStore.addEvent(event, source, options);
        if (result.isNew && source === 'local') {
            pushDebugEvent({ source: 'log', type: String(event.eventType ?? event.deathType ?? 'event'), summary: event.eventDescription || `${event.killers.join(', ')} → ${event.victims.join(', ')}` });
        }
        
        // EventStore handles all the persistence, deduplication, and UI updates
        // Just return compatibility info for existing code
        return { 
            isNew: result.isNew, 
            wasPlayerInvolved: false, // EventStore doesn't track this legacy state
            event: result.event
        };
    } catch (error) {
        logger.error(MODULE_NAME, 'Failed to add event to EventStore:', error);
        // Fall back to legacy behavior
        return addOrUpdateEventLegacy(event);
    }
}

// Legacy event handling for fallback
function addOrUpdateEventLegacy(event: KillEvent): { isNew: boolean, wasPlayerInvolved: boolean } {
    const win = getMainWindow();
    const currentUsername = getCurrentUsername();

    // Recalculate player involvement
    event.isPlayerInvolved = event.killers.includes(currentUsername || '') || event.victims.includes(currentUsername || '') || !!event.eventData?.aboard?.some((a) => a.name === currentUsername);

    let isNew = true;
    let wasPlayerInvolved = false;

    // Simple duplicate check by ID
    const existingGlobalIndex = globalKillEvents.findIndex(ev => ev.id === event.id);
    if (existingGlobalIndex !== -1) {
        isNew = false;
        wasPlayerInvolved = globalKillEvents[existingGlobalIndex].isPlayerInvolved;
        globalKillEvents[existingGlobalIndex] = event;
    } else {
        globalKillEvents.unshift(event);
        if (globalKillEvents.length > MAX_KILL_EVENTS) {
            globalKillEvents.pop();
        }
    }

    // Update player events
    const existingPlayerIndex = killEvents.findIndex(ev => ev.id === event.id);
    if (event.isPlayerInvolved) {
        if (existingPlayerIndex !== -1) {
            killEvents[existingPlayerIndex] = event;
        } else {
            killEvents.unshift(event);
            if (killEvents.length > MAX_KILL_EVENTS) {
                killEvents.pop();
            }
        }
    } else if (existingPlayerIndex !== -1) {
        killEvents.splice(existingPlayerIndex, 1);
    }

    // Send to renderer (skip during backup scanning to avoid flooding the feed)
    if (!suppressRendererUpdates) {
        win?.webContents.send('kill-feed-event', {
            event: event,
            source: 'local'
        });
    }

    return { isNew, wasPlayerInvolved };
}


// Telemetry's boarding history: the ship of the player's own Game.log rows. Never leaves the PC.
const shipHistory = new ShipHistory();
/** Telemetry: the player boarded a ship (className) or left it (null). */
export function noteShipFromTelemetry(className: string | null, at: number): void {
    if (className) shipHistory.entered(className, at);
    else shipHistory.exited(at);
}

// --- Core Event Processing Logic ---

// Receives partial event data, fetches RSI data, formats, adds/updates, and triggers side effects.
// `source` = who is telling us: our own Game.log parser, or the server (its copy of a moment we usually have).
export async function processKillEvent(partialEvent: Partial<KillEvent>, silentMode: boolean, destructionLevel: number = 0, source: 'local' | 'server' = 'local') {
    const win = getMainWindow();
    const currentUsername = getCurrentUsername();

    if (!partialEvent.id || !partialEvent.timestamp) {
        logger.error(MODULE_NAME, "Received partial event without id or timestamp. Skipping.", partialEvent);
        return;
    }

    // 1. Fetch RSI Data (if enabled)
    let profileDataMap: Record<string, ProfileData> = {};
    const isCombat = isCombatEvent({ eventType: partialEvent.eventType, killers: partialEvent.killers ?? [], victims: partialEvent.victims ?? [] });
    // Combine killers and victims, filter out 'Environment' and 'unknown'/'placeholder' names
    const playersToFetch = [
        ...(partialEvent.killers || []),
        ...(partialEvent.victims || [])
    ].filter(p => p && p !== 'Environment' && p !== 'Self-Destruct' && !isShipClass(p) && !/_PU_|NPC_|_\d{6,}$/.test(p) && p.toLowerCase() !== 'unknown'); // Basic filter

    const attackers = (partialEvent.killers || []).filter(p => p && p !== 'Environment' && p !== 'Self-Destruct' && p.toLowerCase() !== 'unknown');

    // (many old events at once are no reason to look everybody up)
    if (playersToFetch.length > 0 && !(silentMode && source === 'server')) {
        try {
            profileDataMap = await fetchRsiProfileData(playersToFetch, attackers);
        } catch (err) {
            logger.error(MODULE_NAME, 'Error fetching RSI data for event', { id: partialEvent.id }, ':', err);
        }
    }

    // 1b. 5.0 logs never name the player's ship: take it from telemetry, by the row's own time (this PC only)
    if (source === 'local' && (!partialEvent.playerShip || partialEvent.playerShip === 'Unknown')) {
        const ship = shipHistory.at(Date.parse(partialEvent.timestamp));
        if (ship) partialEvent.playerShip = ship;
    }

    // 2. Construct Full Event Object
    // Find existing event data if it's an update
    const existingEvent = globalKillEvents.find(ev => ev.id === partialEvent.id);

    // Merge partial data, existing data (if any), and default RSI data
    const victimName = partialEvent.victims?.[0] || 'Unknown';
    const killerName = partialEvent.killers?.[0] || 'Unknown';

    const victimRsiData = profileDataMap[victimName] || existingEvent || defaultProfileData;
    const attackerRsiData = profileDataMap[killerName] || existingEvent || defaultProfileData;


    // Debug logging for death type determination
    if (isCombat && (!partialEvent.deathType || partialEvent.deathType === 'Unknown')) {
        logger.warn(MODULE_NAME, 'Event with Unknown or missing death type:', {
            id: partialEvent.id,
            deathType: partialEvent.deathType,
            damageType: partialEvent.damageType,
            killers: partialEvent.killers,
            victims: partialEvent.victims,
            vehicleType: partialEvent.vehicleType
        });
    }

    logger.debug(MODULE_NAME, 'Event location:', {
        eventId: partialEvent.id,
        partialEventLocation: partialEvent.location,
        existingEventLocation: existingEvent?.location,
        finalLocation: partialEvent.location ?? existingEvent?.location
    });

    const fullEvent: KillEvent = {
        // Base required fields
        id: partialEvent.id,
        timestamp: partialEvent.timestamp,
        killers: partialEvent.killers || (isCombat ? ['Unknown'] : []),
        victims: partialEvent.victims || (isCombat ? ['Unknown'] : []),
        deathType: partialEvent.deathType || 'Unknown',
        eventDescription: '', // Will be formatted below
        isPlayerInvolved: partialEvent.isPlayerInvolved ?? false, // Default to false if not provided

        // Optional fields from partial event or existing event or defaults
        vehicleType: partialEvent.vehicleType || existingEvent?.vehicleType || 'Player',
        vehicleModel: partialEvent.vehicleModel || existingEvent?.vehicleModel || partialEvent.vehicleType || 'Player', // Fallback chain
        vehicleId: partialEvent.vehicleId || existingEvent?.vehicleId,
        location: partialEvent.location ?? existingEvent?.location, // Always prefer new location data (even if empty string) over existing
        weapon: partialEvent.weapon || existingEvent?.weapon,
        damageType: partialEvent.damageType || existingEvent?.damageType,
        gameMode: partialEvent.gameMode || existingEvent?.gameMode || 'Unknown',
        gameVersion: partialEvent.gameVersion || existingEvent?.gameVersion,
        coordinates: partialEvent.coordinates || existingEvent?.coordinates,
        playerShip: partialEvent.playerShip || existingEvent?.playerShip, // Player's ship at time of event

        // Victim RSI Data (prioritize fresh scrape, then existing, then default)
        victimEnlisted: victimRsiData.victimEnlisted || '-',
        victimRsiRecord: victimRsiData.victimRsiRecord || '-',
        victimOrg: victimRsiData.victimOrg || '-',
        victimPfpUrl: victimRsiData.victimPfpUrl || defaultProfileData.victimPfpUrl,

        // Attacker RSI Data (prioritize fresh scrape, then existing, then default)
        attackerEnlisted: attackerRsiData.attackerEnlisted || '-',
        attackerRsiRecord: attackerRsiData.attackerRsiRecord || '-',
        attackerOrg: attackerRsiData.attackerOrg || '-',
        attackerPfpUrl: attackerRsiData.attackerPfpUrl || defaultProfileData.attackerPfpUrl,

        // voidlog.gg's id of this event: its page (the server's copy brings it, ours may come first)
        serverId: partialEvent.serverId || existingEvent?.serverId,

        // Added for details window context
        playerName: currentUsername || '',

        // SC 4.8+ expanded event fields
        eventType: partialEvent.eventType,
        missionName: partialEvent.missionName,
        missionType: partialEvent.missionType,
        missionCategory: partialEvent.missionCategory,
        missionDuration: partialEvent.missionDuration,
        objectiveText: partialEvent.objectiveText,
        partyMember: partialEvent.partyMember,
        destination: partialEvent.destination,
        channelName: partialEvent.channelName,
        visibility: partialEvent.visibility,
        missionOrganization: partialEvent.missionOrganization,
        missionId: partialEvent.missionId,
        objectiveId: partialEvent.objectiveId,
        contractName: partialEvent.contractName,
        contractDefinitionId: partialEvent.contractDefinitionId,
        generatorName: partialEvent.generatorName,
        playerHandle: partialEvent.playerHandle,
        eventData: partialEvent.eventData,
        data: partialEvent.data,
        metadata: partialEvent.metadata?.source ? { source: partialEvent.metadata.source, ...(partialEvent.metadata.sharedVia ? { sharedVia: partialEvent.metadata.sharedVia } : {}) } : undefined,
    };

    // 3. FIXED: Preserve raw entity IDs for consistent frontend resolution
    // Previously resolved entity names here, but this caused inconsistency:
    // - Memory cache: raw IDs
    // - Database: resolved names
    // Now frontend handles ALL entity resolution consistently
    // fullEvent.killers = fullEvent.killers.map(id => getEntityName(id));
    // fullEvent.victims = fullEvent.victims.map(id => getEntityName(id));
    // If vehicleType or vehicleModel can also be entity IDs, resolve them too:
    // fullEvent.vehicleType = getEntityName(fullEvent.vehicleType || 'Unknown');
    // fullEvent.vehicleModel = getEntityName(fullEvent.vehicleModel || 'Unknown');
    // For now, assuming only killers and victims are entity IDs needing resolution.

    // 4. Format Description
    // For new SC 4.8+ events, use the pre-set eventDescription from the parser
    if (partialEvent.eventType && partialEvent.eventDescription) {
        fullEvent.eventDescription = partialEvent.eventDescription;
    } else {
        fullEvent.eventDescription = formatKillEventDescription(
            fullEvent.killers, // Raw entity IDs (for consistent data)
            fullEvent.victims, // Raw entity IDs (for consistent data)
            fullEvent.vehicleType || 'Unknown',
            fullEvent.vehicleModel || 'Unknown',
            fullEvent.deathType,
            destructionLevel // Pass destruction level for context
        );
        // Self-destructs, crashes and deaths aboard say what happened, from the game's own fields.
        fullEvent.eventDescription = shipWords(currentUsername || '', fullEvent.killers, fullEvent.victims, shipLabel(fullEvent.vehicleType, fullEvent.vehicleModel), partialEvent.eventData as KillWordsData) ?? fullEvent.eventDescription;
    }

    // Discover and track event category if present
    if (partialEvent.metadata?.category) {
        const { addDiscoveredCategory } = await import('./config-manager');
        addDiscoveredCategory(partialEvent.metadata.category);
        logger.info(MODULE_NAME, `Discovered new event category: ${partialEvent.metadata.category.id} - ${partialEvent.metadata.category.name}`);
        
        // Preserve category in full event metadata
        if (!fullEvent.metadata) {
            fullEvent.metadata = {};
        }
        fullEvent.metadata.category = partialEvent.metadata.category;
    }

    // 5. Add/Update Event in Lists & Send to Renderer
    const { isNew, event: stored } = await addOrUpdateEvent(fullEvent, source, { silent: silentMode }); // This also sends 'kill-feed-event' IPC

    // 6. Trigger Side Effects (Notifications, API, CSV)
    // Only trigger for significant events (e.g., hard death, collision, combat kill)
    // and potentially only for new events or significant updates?
    // Once per moment: the server's copy of a death we already have is not a second death.
    // A server copy with no local row can be hours old (it was queued, or VOIDLOG was closed): history, not news.
    const recent = justHappened(fullEvent);
    const isSignificantEvent = isNew && isCombat && (source === 'local' || recent) && ['Hard', 'Combat', 'Collision', 'Crash', 'BleedOut', 'Suffocation'].includes(fullEvent.deathType);

    if (isSignificantEvent) {
        // Log to CSV directly (API call removed)
        logKillToCsv(fullEvent)
            .catch((err: any) => logger.error(MODULE_NAME, 'Error logging event to CSV', { id: fullEvent.id }, ':', err));

        // Show Notification (if not silent mode and player involved)
        if (!silentMode && recent && (stored ?? fullEvent).isPlayerInvolved) {
            showNotification(
                deathLabel(fullEvent.deathType),
                fullEvent.eventDescription
            );
        }
    }

    // Old events (a log read again, somebody else's) come by the thousand: they stay out of the log file, which
    // would roll over and lose what a fault needs.
    (silentMode ? logger.debug : logger.info)(
        MODULE_NAME,
        'Processed event:',
        fullEvent.eventDescription, // Keep description as is for now, or break it down further if needed
        `(Silent: ${silentMode}, New: ${isNew}, Involved: ${fullEvent.isPlayerInvolved})`
    );
}


// --- Correlation Logic ---

// Tries to correlate a player death log with a recent vehicle destruction event
export async function correlateDeathWithDestruction(timestamp: string, playerName: string, silentMode: boolean) {
    const timestampMs = new Date(timestamp).getTime();
    const win = getMainWindow();
    const currentUsername = getCurrentUsername();

    logger.debug(MODULE_NAME, 'Attempting correlation for player death:', { victim: playerName }, 'at', timestamp);

    let targetEvent: KillEvent | null = null;
    let targetEventIndex = -1; // Index in globalKillEvents

    // Search global events for a potential match (vehicle destruction placeholder)
    targetEvent = globalKillEvents.find((event, index) => {
        // Basic criteria: Is it a vehicle event? Is the victim a placeholder (vehicle name)? Is it recent?
        if (event.id.startsWith('v_kill_') && // Check if it's a vehicle kill ID
            event.victims.length === 1 && // Usually starts with one victim
            event.victims[0] === event.vehicleType && // Victim is the placeholder vehicle type
            Math.abs(timestampMs - new Date(event.timestamp).getTime()) < 15000 // 15 sec window
           )
        {
            targetEventIndex = index;
            return true;
        }
        return false;
    }) || null;

    if (!targetEvent) {
        logger.debug(MODULE_NAME, 'Correlation: No recent vehicle destruction placeholder found for player', { victim: playerName });
        // Optional: Create a simple 'Player Death' event if no correlation?
        // For now, do nothing if no correlation.
        return;
    }

    logger.info(MODULE_NAME, 'Correlation: Found event', { id: targetEvent.id }, 'to update for player', { victim: playerName });

    // --- Update the Found Event ---
    const originalVictimPlaceholder = targetEvent.victims[0]; // Should be vehicleType
    // Resolve playerName just in case it's an ID, though typically it's a name here.
    // More importantly, ensure killers are resolved if they haven't been already.
    targetEvent.victims = [getEntityName(playerName)]; // Replace placeholder with actual player name (resolved)

    logger.info(MODULE_NAME, 'Updated victim in event', { id: targetEvent.id }, 'from', { ship: originalVictimPlaceholder }, 'to', { victim: targetEvent.victims[0] });

    // Fetch RSI data for the newly identified player victim (async)
    fetchRsiProfileData([playerName], []).then(profileDataMap => {
         if (targetEvent && profileDataMap[playerName]) { // Check event still exists and data was fetched
             const victimData = profileDataMap[playerName];
             targetEvent.victimEnlisted = victimData.victimEnlisted || '-';
             targetEvent.victimRsiRecord = victimData.victimRsiRecord || '-';
             targetEvent.victimOrg = victimData.victimOrg || '-';
             targetEvent.victimPfpUrl = victimData.victimPfpUrl || defaultProfileData.victimPfpUrl;
             logger.debug(MODULE_NAME, 'Updated RSI data for correlated victim', { victim: playerName }, 'in event', { id: targetEvent.id });
             // Re-send the updated event to the renderer
             addOrUpdateEvent(targetEvent); // Use helper to update and resend
         }
     }).catch(err => logger.error(MODULE_NAME, 'Error fetching RSI data for correlated victim', { victim: playerName }, ':', err));


    // FIXED: Preserve raw entity IDs for consistent frontend resolution
    // Previously resolved killer names here, but this caused data inconsistency
    // targetEvent.killers = targetEvent.killers.map(id => getEntityName(id));

    // Update description based on new victim info (and potentially resolved killer names)
    const destructionLevel = ['Hard', 'Combat', 'Collision', 'Crash'].includes(targetEvent.deathType) ? 2 : (targetEvent.deathType === 'Soft' ? 1 : 0);
    targetEvent.eventDescription = formatKillEventDescription(
        targetEvent.killers, // Raw entity IDs (consistent with data storage)
        targetEvent.victims, // Raw entity IDs (consistent with data storage) 
        targetEvent.vehicleType || 'Unknown Vehicle', // Raw entity IDs preserved
        targetEvent.vehicleModel || 'Unknown Model',   // Raw entity IDs preserved
        targetEvent.deathType,
        destructionLevel
    );

    // Update player involvement flag & add/remove from player list if necessary
    const { wasPlayerInvolved } = await addOrUpdateEvent(targetEvent, 'local'); // This handles list management and renderer update

    // Show notification if player involvement changed or was already involved
    if (!silentMode && targetEvent.isPlayerInvolved) {
         showNotification(
             `${targetEvent.deathType} Event`,
             targetEvent.eventDescription
         );
    }

    // Decide if/how to update API/CSV. Sending again might create duplicates.
    // Let's skip re-sending for now to avoid duplicates.
    logger.debug(MODULE_NAME, 'Correlation: Skipping API/CSV update for event', { id: targetEvent.id }, 'after correlation.');
}


// --- Formatting and Type Determination ---
// Moved from main.ts

export function determineDeathType(
    level: number,
    damageType: string,
    caused_by: string,
    driver: string | null
): KillEvent['deathType'] {
    const isSelfInflicted = (caused_by === 'unknown' || (driver && caused_by === driver));
    
    logger.debug(MODULE_NAME, 'Determining death type:', {
        level,
        damageType,
        caused_by,
        driver,
        isSelfInflicted
    });

    // Handle specific damage types first (highest priority)
    if (damageType === 'Collision' || damageType === 'Crash') {
        const result = isSelfInflicted ? 'Crash' : 'Collision';
        logger.debug(MODULE_NAME, `Death type determined (collision): ${result}`);
        return result;
    }
    
    if (damageType === 'BleedOut') {
        logger.debug(MODULE_NAME, 'Death type determined (bleed): BleedOut');
        return 'BleedOut';
    }
    if (damageType === 'SuffocationDamage') {
        logger.debug(MODULE_NAME, 'Death type determined (suffocation): Suffocation');
        return 'Suffocation';
    }
    if (damageType === 'Combat') {
        // Combat damage should prioritize destruction level
        if (level >= 2) {
            logger.debug(MODULE_NAME, `Death type determined (combat level ${level}): Hard`);
            return 'Hard';
        }
        if (level === 1) {
            logger.debug(MODULE_NAME, 'Death type determined (combat level 1): Soft');
            return 'Soft';
        }
        // Level 0 combat damage
        logger.debug(MODULE_NAME, 'Death type determined (combat level 0): Combat');
        return 'Combat';
    }
    
    // Handle destruction levels (high priority)
    if (level === 1) {
        logger.debug(MODULE_NAME, 'Death type determined (level 1): Soft');
        return 'Soft';
    }
    if (level >= 2) {
        logger.debug(MODULE_NAME, `Death type determined (level ${level}): Hard`);
        return 'Hard';
    }
    
    // Handle environmental causes more intelligently
    if (caused_by === 'Environment') {
        // For environmental damage, try to infer from damage type
        if (damageType && damageType !== 'Unknown') {
            // Return the damage type as death type for environmental
            logger.debug(MODULE_NAME, `Environmental death with damage type: ${damageType} -> Unknown`);
            return 'Unknown'; // Keep as Unknown for now, but log for investigation
        }
        logger.debug(MODULE_NAME, 'Death type determined (environment): Unknown');
        return 'Unknown';
    }
    
    // Handle self-inflicted damage more intelligently
    if (isSelfInflicted) {
        // If there's vehicle destruction, it's likely a crash
        if (level > 0) {
            logger.debug(MODULE_NAME, `Death type determined (self-inflicted level ${level}): Crash`);
            return 'Crash';
        }
        // Otherwise, unknown self-inflicted damage
        logger.debug(MODULE_NAME, 'Death type determined (self-inflicted level 0): Unknown');
        return 'Unknown';
    }
    
    // Combat damage from external sources
    if (level === 0 && caused_by && caused_by !== 'unknown') {
        // Level 0 damage from external source - could be light combat
        logger.debug(MODULE_NAME, 'Death type determined (level 0 external): Combat');
        return 'Combat';
    }

    const result = 'Combat'; // Default assumption for external damage
    logger.debug(MODULE_NAME, `Death type determined: ${result}`);
    return result;
}


export function formatKillEventDescription(
    killers: string[],
    victims: string[],
    vehicleType: string,
    vehicleModel: string,
    deathType: KillEvent['deathType'],
    destructionLevel: number = 0
): string {
    const isVictimShipPlaceholder = victims.length === 1 && victims[0] === vehicleType; // Check if victim is placeholder
    const victimName = isVictimShipPlaceholder ? vehicleType.replace(/_/g, ' ') : (victims.filter(v => !/^unknown$/i.test(v)).join(' + ') || 'Someone');
    const validKillers = killers.filter(k => k && k !== 'unknown' && k !== 'Environment');
    const killerName = validKillers.join(' + ') || (killers.includes('Environment') ? 'Environment' : 'Unknown');
    const someoneDidIt = validKillers.some(k => k !== 'Unknown'); // never "Unknown destroyed ..."
    const craftName = vehicleModel !== 'Player' && vehicleModel !== 'Unknown' ? vehicleModel.replace(/_/g, ' ') : '';

    switch (deathType) {
        case 'Suffocation': return `${victimName} suffocated`;
        case 'BleedOut': return `${victimName} bled out`;
        case 'Crash': return `${victimName}${craftName ? ` (${craftName})` : ''} crashed`;
        case 'Collision':
            if (validKillers.length > 0) {
                return isVictimShipPlaceholder
                    ? `${killerName}'s vessel collided with ${victimName}`
                    : `${killerName} collided with ${victimName}${craftName ? ` (${craftName})` : ''}`;
            } else {
                return `A collision occurred involving ${victimName}${craftName ? ` (${craftName})` : ''}`; // Collision with unknown cause
            }
        case 'Soft':
            if (!someoneDidIt) return `${victimName}${craftName && !isVictimShipPlaceholder ? `'s ${craftName}` : ''} was disabled`;
            return isVictimShipPlaceholder
                ? `${killerName} disabled ${victimName}`
                : `${killerName} disabled ${victimName}${craftName ? `'s ${craftName}` : ''}`;
        case 'Hard':
        case 'Combat': // Treat Combat similar to Hard for description
             if (!someoneDidIt) return `${victimName}${craftName && !isVictimShipPlaceholder ? `'s ${craftName}` : ''} was destroyed`;
             return isVictimShipPlaceholder
                 ? `${killerName} destroyed ${victimName}`
                 : `${killerName} destroyed ${victimName}${craftName ? `'s ${craftName}` : ''}`;
        default: // Unknown or other types
            if (killers.includes('Environment')) return `${victimName} succumbed to environmental factors`;
            if (!someoneDidIt) return `${victimName} died`;
            return `${killerName} defeated ${victimName}`;
    }
}


// --- Accessors and Management ---

export async function getKillEvents(limit = MAX_KILL_EVENTS): Promise<KillEvent[]> {
    logger.debug(MODULE_NAME, `getKillEvents called with limit ${limit}`);
    
    // Ensure EventStore is initialized
    if (!eventStore) {
        logger.info(MODULE_NAME, 'EventStore not initialized when getting player events, initializing now...');
        try {
            eventStore = await getOrInitializeEventStore();
        } catch (error) {
            logger.error(MODULE_NAME, 'Failed to initialize EventStore for getKillEvents:', error);
            // Fallback to legacy array
            logger.debug(MODULE_NAME, `EventStore initialization failed, using legacy array with ${killEvents.length} events`);
            return killEvents.slice(0, Math.min(limit, killEvents.length));
        }
    }
    
    if (eventStore) {
        // Get events from EventStore with player filter
        const memoryEvents = eventStore.getMemoryEvents();
        const playerEvents = memoryEvents.filter(e => e.isPlayerInvolved);
        logger.debug(MODULE_NAME, `EventStore available, returning ${playerEvents.length} player events from ${memoryEvents.length} total`);
        return playerEvents.slice(0, Math.min(limit, playerEvents.length));
    }
    
    // Fallback to legacy array
    logger.debug(MODULE_NAME, `EventStore not available, using legacy array with ${killEvents.length} events`);
    return killEvents.slice(0, Math.min(limit, killEvents.length));
}

export async function getGlobalKillEvents(limit = MAX_KILL_EVENTS): Promise<KillEvent[]> {
    logger.debug(MODULE_NAME, `getGlobalKillEvents called with limit ${limit}`);
    
    // Ensure EventStore is initialized
    if (!eventStore) {
        logger.info(MODULE_NAME, 'EventStore not initialized when getting events, initializing now...');
        try {
            eventStore = await getOrInitializeEventStore();
        } catch (error) {
            logger.error(MODULE_NAME, 'Failed to initialize EventStore for getGlobalKillEvents:', error);
            // Fallback to legacy array
            logger.debug(MODULE_NAME, `EventStore initialization failed, using legacy array with ${globalKillEvents.length} events`);
            return globalKillEvents.slice(0, Math.min(limit, globalKillEvents.length));
        }
    }
    
    if (eventStore) {
        // Get events from EventStore
        return eventStore.getRecentEvents(limit);
    }
    
    // Fallback to legacy array
    logger.debug(MODULE_NAME, `EventStore not available, using legacy array with ${globalKillEvents.length} events`);
    return globalKillEvents.slice(0, Math.min(limit, globalKillEvents.length));
}

// Clears all events (used for rescan/debug)
export async function clearEvents(): Promise<void> {
    if (eventStore) {
        await eventStore.clearAllEvents();
        logger.info(MODULE_NAME, "Cleared all events via EventStore.");
    } else {
        // Legacy behavior
        killEvents.length = 0;
        globalKillEvents.length = 0;
        logger.info(MODULE_NAME, "Cleared in-memory kill events (legacy).");
        // Notify renderer to clear its display as well
        const win = getMainWindow();
        win?.webContents.send('kill-feed-event', null); // Send null event to signal clear
    }
    
    // CRITICAL: Reset parser state to clear stale location data
    resetParserState();
    logger.info(MODULE_NAME, "Reset parser state including location data.");
}

// New EventStore accessor functions
export function getCurrentEventStore(): EventStore | null {
    return eventStore || null;
}

export async function searchEvents(query: string, limit = 25, offset = 0) {
    try {
        // Ensure EventStore is initialized
        if (!eventStore) {
            logger.info(MODULE_NAME, 'EventStore not initialized when searching, initializing now...');
            eventStore = await getOrInitializeEventStore();
        }
        
        logger.debug(MODULE_NAME, `Searching for "${query}" (limit: ${limit}, offset: ${offset})`);
        const result = await eventStore.searchEvents(query, limit, offset);
        logger.debug(MODULE_NAME, `Search returned ${result.events.length} results (hasMore: ${result.hasMore})`);
        return result;
    } catch (error) {
        logger.error(MODULE_NAME, `Search failed for query "${query}":`, error);
        // Return empty results instead of throwing
        return { events: [], total: 0, hasMore: false };
    }
}

/** Events older than what the feed shows. */
export async function loadEventsBefore(before: { time: number; ids: string[] }, limit = 25) {
    eventStore ??= await getOrInitializeEventStore();
    return eventStore.getEventsBefore(before, limit);
}

export async function loadMoreEvents(limit = 25, offset = 0) {
    try {
        // Ensure EventStore is initialized
        if (!eventStore) {
            logger.info(MODULE_NAME, 'EventStore not initialized when loading more, initializing now...');
            eventStore = await getOrInitializeEventStore();
        }
        
        // CRITICAL FIX: Explicitly request ALL events, not just player events
        logger.debug(MODULE_NAME, `Loading more events with playerOnly: false (limit: ${limit}, offset: ${offset})`);
        return await eventStore.loadMoreEvents({ 
            limit, 
            offset, 
            playerOnly: false  // 🔥 EXPLICIT FIX: Load ALL events, not just player events
        });
    } catch (error) {
        logger.error(MODULE_NAME, 'Failed to load more events:', error);
        return { events: [], hasMore: false, totalLoaded: 0 };
    }
}

export function getEventStoreStats() {
    if (!eventStore) {
        return null;
    }
    return eventStore.getStats();
}
