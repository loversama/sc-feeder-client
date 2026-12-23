/** A game ship id starts with its maker's code. An underscore alone says nothing: player names have them too. */
export const isShipClass = (id: string | undefined): boolean => /^(AEGS|ANVL|ARGO|BANU|CNOU|CRUS|DRAK|ESPR|GAMA|GLSN|GRIN|KRIG|MISC|MRAI|ORIG|RSI|TMBL|VNCL|XIAN|XNAA)_/i.test(id ?? '');
