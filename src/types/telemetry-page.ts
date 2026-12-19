import type { PersonFrame, TelemetryPageFrame, TelemetryPerson } from '../../shared/telemetry/page-types';

/** `window.voidlogTelemetry` (electron/preload.ts). */
export interface VoidlogTelemetryApi {
  get(): Promise<TelemetryPageFrame | null>;
  subscribe(visible: boolean): void;
  unsubscribe(): void;
  onFrame(cb: (f: TelemetryPageFrame) => void): () => void;
  people(): Promise<TelemetryPerson[]>;
  watch(person: TelemetryPerson | null): Promise<void>;
  onPerson(cb: (f: PersonFrame) => void): () => void;
  popout(): Promise<boolean>;
  popoutState(): Promise<{ open: boolean; onTop: boolean }>;
  setOnTop(on: boolean): Promise<boolean>;
  onPopoutChanged(cb: (open: boolean) => void): () => void;
}
