/** The app's one kit store, with the game's item names. */
import { KitStore } from './kit-store';
import { nameOfItem } from './item-names';
import * as logger from './logger';

export const kitStore = new KitStore(nameOfItem, undefined, (line) => logger.info('Injuries', line));
