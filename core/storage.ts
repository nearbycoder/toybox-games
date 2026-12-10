// Small persistent key-value store: localStorage, with an in-memory fallback
// for private windows and browsers that block storage.

const memory = new Map<string, string>();

export function storageGet(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return memory.get(key) ?? null;
  }
}

export function storageSet(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    memory.set(key, value);
  }
}
