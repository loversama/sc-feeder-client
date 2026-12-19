/** Encodes frames the way the 5.0.205 game does: our main schema plus the fields only local-schema.ts reads. */
import protobuf from 'protobufjs';
import 'protobufjs/ext/descriptor/index.js';
import { SCHEMA_DESC_BASE64 } from '../../electron/modules/telemetry/schema-desc';
import { localFrameType } from '../../electron/modules/telemetry/local-schema';
import type { Obj } from '../../shared/telemetry/live-model';

const PKG = 'sc.game.telemetry.v1';
let full: protobuf.Type | null = null;

export function fullFrameType(): protobuf.Type {
  if (full) return full;
  const root = (protobuf.Root as any).fromDescriptor(Buffer.from(SCHEMA_DESC_BASE64, 'base64')) as protobuf.Root;
  const local = localFrameType().parent as protobuf.Namespace;
  for (const t of local.nestedArray as protobuf.Type[]) {
    const copy = new protobuf.Type(`Local${t.name}`);
    for (const f of t.fieldsArray) copy.add(new protobuf.Field(f.name, f.id, /^[A-Z]/.test(f.type) ? `Local${f.type}` : f.type, f.repeated ? 'repeated' : undefined));
    root.define(PKG).add(copy);
  }
  const graft = (to: string, from: string) => {
    const target = root.lookupType(`${PKG}.${to}`);
    for (const f of (root.lookupType(`${PKG}.Local${from}`) as protobuf.Type).fieldsArray) if (!target.fieldsById[f.id]) target.add(new protobuf.Field(f.name, f.id, f.type, f.repeated ? 'repeated' : undefined));
  };
  graft('VehicleState', 'VehicleState');
  graft('ActorState', 'ActorState');
  graft('TelemetryStreamResponse', 'Frame');
  return (full = root.lookupType(`${PKG}.TelemetryStreamResponse`));
}

const merge = (a: any, b: any): any => {
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(b)) return b === undefined ? a : b;
  const o: Obj = { ...a };
  for (const k of Object.keys(b)) o[k] = merge(a[k], b[k]);
  return o;
};
export function encodeFull(frame: Obj, local: Obj = {}): Uint8Array {
  const t = fullFrameType();
  return t.encode(t.fromObject(merge(frame, local))).finish();
}
