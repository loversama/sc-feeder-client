import { emitted, deaths } from './stubs';
export const processKillEvent = async (event: any, _silent: boolean, level = 0) => { emitted.push({ event, level }); };
export const addOrUpdateEvent = async () => ({ isNew: true });
export const correlateDeathWithDestruction = async (_timestamp: string, playerName: string) => { deaths.push(playerName); };
export const formatKillEventDescription = () => '';
export const determineDeathType = () => 'Unknown';
export const getKillEvents = () => [];
export const getGlobalKillEvents = () => [];
export const clearEvents = () => {};
