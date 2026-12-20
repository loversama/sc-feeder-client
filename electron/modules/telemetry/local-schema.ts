/**
 * Second, separate reading of each game frame for the fields Star Citizen added in 5.0.205: quantum travel,
 * location, tracked contract, CrimeStat, operator mode and game state.
 *
 * The main schema (schema-desc.ts) deliberately does not know them, so the normal frame - the one that feeds
 * the shared snapshot, events, recordings and the debug overlay - cannot hold them: protobuf drops unknown fields
 * on decoding. Only LocalTelemetry gets what is read here. From there, only the place and the quantum trip
 * (MapFrame) leave this PC, and only for players who chose orgs or a party for their live telemetry
 * (telemetry-service.ts #shareMap). Contract, CrimeStat, operator mode and game stage never do.
 *
 * Written by hand from the wire facts (field number and type per message); names are ours. Enum values are
 * read as plain numbers and worded below. Fields we have no use for, such as the player's name and the
 * game's debug info, are left out on purpose.
 */
import protobuf from 'protobufjs';

type FieldSpec = [number: number, name: string, type: string, rule?: 'repeated'];

const MESSAGES: Record<string, FieldSpec[]> = {
  Frame: [[3, 'vehicle', 'Vehicle'], [6, 'actor', 'Actor'], [9, 'game', 'Game']],
  Vehicle: [[2, 'state', 'VehicleState']],
  VehicleState: [[13, 'quantum', 'Quantum']],
  Quantum: [[1, 'phase', 'int32'], [2, 'spool', 'float'], [3, 'calibration', 'float'], [4, 'target', 'Place'], [5, 'eta', 'float'], [6, 'distance', 'double']],
  Place: [[1, 'id', 'string'], [2, 'label', 'string']],
  Actor: [[2, 'state', 'ActorState']],
  ActorState: [[5, 'operator', 'int32'], [6, 'whereabouts', 'Whereabouts'], [7, 'contract', 'Contract'], [8, 'crime', 'uint32']],
  Whereabouts: [[1, 'path', 'Place', 'repeated'], [2, 'law', 'Place'], [3, 'armistice', 'bool']],
  Contract: [[1, 'revision', 'uint32'], [2, 'details', 'ContractDetails']],
  ContractDetails: [[2, 'title', 'string'], [3, 'from', 'string'], [4, 'step', 'ContractStep'], [5, 'done', 'uint32'], [6, 'total', 'uint32'], [7, 'ends', 'int64']],
  ContractStep: [[1, 'text', 'string']],
  Game: [[1, 'stage', 'int32'], [2, 'menu', 'bool'], [3, 'mode', 'string']],
};

export const QUANTUM_PHASES = ['unknown', 'off', 'idle', 'aligning', 'travelling', 'cooldown'] as const;
export const OPERATOR_MODES: Record<number, string> = { 2: 'Flight', 3: 'Combat', 4: 'Turret', 5: 'Missiles', 6: 'Scanning', 7: 'Mining', 8: 'Quantum', 9: 'Refuelling', 11: 'Salvage' };
export const GAME_STAGES = ['', 'Main menu', 'Loading', 'In game'] as const;

export type Place = { id?: string; label?: string };
export type LocalFrame = {
  vehicle?: { state?: { quantum?: { phase?: number; spool?: number; calibration?: number; target?: Place; eta?: number; distance?: number } } };
  actor?: {
    state?: {
      operator?: number;
      whereabouts?: { path?: Place[]; law?: Place; armistice?: boolean };
      contract?: { revision?: number; details?: { title?: string; from?: string; step?: { text?: string }; done?: number; total?: number; ends?: number } };
      crime?: number;
    };
  };
  game?: { stage?: number; menu?: boolean; mode?: string };
};

let frameType: protobuf.Type | null = null;
export function localFrameType(): protobuf.Type {
  if (frameType) return frameType;
  const ns = new protobuf.Root().define('voidlog.local');
  for (const [name, fields] of Object.entries(MESSAGES)) {
    const t = new protobuf.Type(name);
    for (const [n, field, type, rule] of fields) t.add(new protobuf.Field(field, n, type, rule));
    ns.add(t);
  }
  return (frameType = ns.lookupType('Frame'));
}

export function decodeLocal(raw: Uint8Array): LocalFrame {
  const t = localFrameType();
  return t.toObject(t.decode(raw), { longs: Number }) as LocalFrame;
}
