// settings-store for the windows test: in memory.
import { files } from './windows-stubs.cjs';

export default class Store {
  constructor({ name, defaults }) {
    this.name = name;
    if (!files.has(name)) files.set(name, structuredClone(defaults ?? {}));
  }
  get(k) {
    return structuredClone(files.get(this.name)[k]);
  }
  set(k, v) {
    files.get(this.name)[k] = structuredClone(v);
  }
}
