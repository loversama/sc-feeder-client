/**
 * What the player wears and carries, rebuilt from Game.log one line at a time. Pure and without imports.
 * Feed every line of the current session, from its first; `reader.kit` is the result.
 *
 * Nothing is guessed. A slot is absent while the log never mentioned it, null when it is known to be empty.
 * Known gap: an item dropped, or taken from the player, writes no line, so it stays until the next full list.
 */
export type KitSlot =
  | 'helmet' | 'core' | 'arms' | 'legs' | 'undersuit' | 'backpack'
  | 'primary1' | 'primary2' | 'sidearm' | 'gadget' | 'hand';

export type KitItem = {
  /** The game's entity id. It stays on this PC. */
  id: string;
  /** The game's class name; itemName() turns it into words. */
  cls: string;
  /** Named by the player's own body list: left behind at death. */
  lost: boolean;
};

export type Kit = {
  slots: Partial<Record<KitSlot, KitItem | null>>;
  /** Where the helmet in `slots.helmet` is. */
  helmetAt: 'head' | 'belt' | 'hand';
  /** The place the gun in `slots.hand` was carried in, so it can be shown as out; null if it came from none. */
  handFrom: KitSlot | null;
  /** The player died and no full list has arrived since. */
  lost: boolean;
  /** Log time of the last full list, null before the first. */
  fullAt: string | null;
};

export const KIT_SLOTS: readonly KitSlot[] = ['helmet', 'core', 'arms', 'legs', 'undersuit', 'backpack', 'primary1', 'primary2', 'sidearm', 'gadget', 'hand'];

const PORTS: Record<string, KitSlot> = {
  Armor_Torso: 'core', Armor_Arms: 'arms', Armor_Legs: 'legs', Armor_Undersuit: 'undersuit', backpack: 'backpack',
  wep_stocked_2: 'primary1', wep_stocked_3: 'primary2', wep_sidearm: 'sidearm', utility_attach_1: 'gadget',
};
/** Attachment lines this close together are one list (a full one is written within a few milliseconds). */
const ONE_LIST_MS = 1000;

const GUN = /_(rifle|pistol|smg|lmg|sniper|shotgun|launcher|glauncher|railgun|crossbow)(_|$)/i;
const isGun = (cls: string) => GUN.test(cls) && !/_mag(_|$)/i.test(cls);
const isHelmet = (cls: string) => /helmet/i.test(cls);

const ATTACHMENT = /^<([^>]+)> \[Notice\] <AttachmentReceived> Player\[[^\]]+\] Attachment\[[^,]+,\s*([^,]+),\s*(\d+)\] Status\[(\w+)\] Port\[([^\]]+)\]/;
const STORED = /<StoreItem> Request\[\d+\] store '[^']*?_(\d+)' /;
const BODY_LIST_ITEM = /^<([^>]+)> .*?<Adding non kept item \[CSCActorCorpseUtils::PopulateItemPortForItemRecoveryEntitlement\]>\s+Item '[^']*?_(\d+) - Class\(.*?Port Name '([^']+)'/;
const GAME_MODE = /Loading GameModeRecord='([^']*)'/;
const NEW_SESSION = /--system-trace-env-id='[a-z]+-sc-alpha-/;
const LOGIN = /<AccountLoginCharacterStatus_Character>.*?\bgeid (\d+)\b/;

const unknown = (): Kit => ({ slots: {}, helmetAt: 'head', handFrom: null, lost: false, fullAt: null });

export class KitReader {
  kit: Kit = unknown();
  /** The menu writes a suit of its own: lists count only once a game mode other than the menu loads. */
  private mode: string | null = null;
  private character: string | null = null;
  /** The player's own body ids this session, to tell their body list from anybody else's. */
  private readonly bodies = new Set<string>();
  /** When the body list being read is the player's own, the time of its body line. */
  private ownListAt = -Infinity;
  private listAt = -Infinity;
  private inList = new Set<KitSlot>();

  /** Back to "not known": a new session, another character, another channel. */
  reset(): void {
    this.mode = null;
    this.character = null;
    this.bodies.clear();
    this.ownListAt = -Infinity;
    this.clearKit();
  }

  line(line: string): void {
    let m: RegExpExecArray | null;
    if (line.includes('<AttachmentReceived>')) {
      m = ATTACHMENT.exec(line);
      if (m && this.mode && m[4] !== 'local') this.attach(m[1], m[2].trim(), m[3], m[5]);
    } else if (line.includes('<StoreItem>')) {
      m = STORED.exec(line);
      if (m) this.drop(m[1]);
    } else if (line.includes('CSCActorCorpseUtils')) {
      m = BODY_LIST_ITEM.exec(line);
      if (m) this.bodyList(Date.parse(m[1]), m[2], m[3]);
    } else if ((m = GAME_MODE.exec(line))) {
      const mode = m[1] === 'SC_Frontend' ? null : m[1];
      if (mode !== this.mode) this.clearKit();
      this.mode = mode;
    } else if (NEW_SESSION.test(line)) {
      this.reset();
    } else if ((m = LOGIN.exec(line))) {
      if (this.character && m[1] !== this.character) { this.bodies.clear(); this.clearKit(); }
      this.character = m[1];
    }
  }

  private clearKit(): void {
    this.kit = unknown();
    this.listAt = -Infinity;
    this.inList.clear();
  }

  private attach(time: string, cls: string, id: string, port: string): void {
    const at = Date.parse(time);
    if (at - this.listAt > ONE_LIST_MS) this.inList.clear();
    this.listAt = at;
    if (port === 'Body_ItemPort') this.bodies.add(id);

    if (port === 'Body_ItemPort') this.fullList(time);
    else if (port === 'Armor_Helmet') this.helmet(cls, id, 'head');
    else if (port === 'helmethook_attach' && isHelmet(cls)) this.helmet(cls, id, 'belt');
    else if (port === 'weapon_attach_hand_left' && isHelmet(cls)) this.helmet(cls, id, 'hand');
    else if (port === 'weapon_attach_hand_right') {
      // A gun is shown in hand. Anything else (food, drink, MedPen, tool, box) shows nothing, but it did
      // leave the place it was carried in.
      const was = KIT_SLOTS.find((s) => this.kit.slots[s]?.id === id);
      const from = was === 'hand' ? this.kit.handFrom : (was ?? null);
      this.drop(id);
      this.kit.slots.hand = null;
      this.kit.handFrom = null;
      if (isGun(cls)) {
        this.put('hand', cls, id);
        this.kit.handFrom = from;
      }
    } else if (PORTS[port]) this.put(PORTS[port], cls, id);
  }

  /** The list that names the body is the whole kit: whatever it did not name is empty. */
  private fullList(time: string): void {
    for (const slot of KIT_SLOTS) if (!this.inList.has(slot)) this.kit.slots[slot] = null;
    if (!this.inList.has('helmet')) this.kit.helmetAt = 'head';
    this.kit.handFrom = null;
    this.kit.lost = false;
    this.kit.fullAt = time;
  }

  private helmet(cls: string, id: string, where: Kit['helmetAt']): void {
    this.put('helmet', cls, id);
    this.kit.helmetAt = where;
  }

  private put(slot: KitSlot, cls: string, id: string): void {
    this.drop(id);
    if (slot === this.kit.handFrom) this.kit.handFrom = null; // something else is carried there now
    this.kit.slots[slot] = { id, cls, lost: false };
    this.inList.add(slot);
  }

  private drop(id: string): void {
    if (this.kit.slots.hand?.id === id) this.kit.handFrom = null;
    for (const slot of KIT_SLOTS) if (this.kit.slots[slot]?.id === id) this.kit.slots[slot] = null;
  }

  /**
   * A list starts with its body. Only the player's own body makes it their death: gear changes hands, so
   * an item they once had can be on somebody else's.
   */
  private bodyList(at: number, id: string, port: string): void {
    if (port === 'Body_ItemPort') {
      this.ownListAt = this.bodies.has(id) ? at : -Infinity;
      if (this.ownListAt === at) this.kit.lost = true;
    }
    if (at - this.ownListAt > ONE_LIST_MS) return;
    for (const slot of KIT_SLOTS) {
      const item = this.kit.slots[slot];
      if (item?.id === id) item.lost = true;
    }
  }
}

/** What the Telemetry page is given: names instead of the game's entity ids, which stay with the reader. */
export type KitViewItem = { cls: string; name: string; lost: boolean };
export type KitView = Omit<Kit, 'slots'> & { slots: Partial<Record<KitSlot, KitViewItem | null>> };

export function kitView(kit: Kit, nameOf: (cls: string) => string): KitView {
  const slots: KitView['slots'] = {};
  for (const slot of KIT_SLOTS) {
    const item = kit.slots[slot];
    if (item !== undefined) slots[slot] = item && { cls: item.cls, name: nameOf(item.cls), lost: item.lost };
  }
  return { ...kit, slots };
}

/**
 * The gear in its smallest form, for showing it to party or org later: class per slot, what is in hand, no
 * entity ids and no names. Nothing sends it today; that needs its own sharing switch, off by default.
 */
export type KitCompact = {
  slots: Partial<Record<KitSlot, string | null>>;
  helmetAt: Kit['helmetAt'];
  handFrom: KitSlot | null;
  lost: boolean;
};

export function kitCompact(kit: Kit | KitView): KitCompact {
  const slots: KitCompact['slots'] = {};
  for (const slot of KIT_SLOTS) {
    const item = kit.slots[slot];
    if (item !== undefined) slots[slot] = item && item.cls;
  }
  return { slots, helmetAt: kit.helmetAt, handFrom: kit.handFrom, lost: kit.lost };
}
