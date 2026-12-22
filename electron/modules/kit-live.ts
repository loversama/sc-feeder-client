/** The app's one kit store, with the game's item names. */
import { KitStore } from './kit-store';
import { nameOfItem } from './item-names';

export const kitStore = new KitStore(nameOfItem);
