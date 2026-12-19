import names from '../../shared/data/item-names.json';
import { itemName, type ItemNames } from '../../shared/item-names';
import type { KillEvent } from '../../shared/types';

/** "klwe_rifle_energy_01_mag" -> "Gallant Rifle Battery (45 cap)" */
export const nameOfItem = (code: string | undefined | null): string => itemName(code, names as ItemNames);

/** Purchases saved before names existed get theirs when they are read. */
export function withItemName(event: KillEvent): KillEvent {
  if (event.eventType !== 'shop_transaction' || !event.eventData || event.eventData.itemName) return event;
  return { ...event, eventData: { ...event.eventData, itemName: nameOfItem(event.eventData.item as string) } };
}
