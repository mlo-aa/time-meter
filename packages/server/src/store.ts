import { readFileSync, renameSync, writeFileSync } from "node:fs";
import { Store } from "mppx/server";

/**
 * Almacén en un archivo JSON con escritura atómica. Sirve para UN solo proceso;
 * con varias instancias hay que usar un almacén con `update()` atómico de verdad.
 */
export function fileStore(path: string): Store.AtomicStore {
  let data: Record<string, unknown> = {};
  try {
    data = JSON.parse(readFileSync(path, "utf8"));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
  const flush = () => {
    writeFileSync(`${path}.tmp`, JSON.stringify(data), { mode: 0o600 });
    renameSync(`${path}.tmp`, path);
  };
  const copy = (value: unknown) => (value === undefined ? null : structuredClone(value));
  return Store.from({
    async get(key: string) {
      return copy(data[key]) as never;
    },
    async put(key: string, value: unknown) {
      data[key] = structuredClone(value);
      flush();
    },
    async delete(key: string) {
      delete data[key];
      flush();
    },
    async update(key: string, fn: (current: never) => Store.Change<unknown, unknown>) {
      const change = fn(copy(data[key]) as never);
      if (change.op === "set") data[key] = structuredClone(change.value);
      if (change.op === "delete") delete data[key];
      if (change.op !== "noop") flush();
      return change.result;
    },
  } as never) as Store.AtomicStore;
}
