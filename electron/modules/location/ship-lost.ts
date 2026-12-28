/** The log says the player's own ship is gone. No imports: the parser calls it, the location module listens. */
let heard: ((ship: string) => void) | null = null;
export const onOwnShipLost = (fn: (ship: string) => void): void => void (heard = fn);
export const ownShipLost = (ship: string): void => heard?.(ship);
