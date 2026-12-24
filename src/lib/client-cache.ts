const cache = new Map<string, unknown>();

export function getCached<T>(key: string): T | undefined {
  return cache.get(key) as T | undefined;
}

export function setCached<T>(key: string, value: T): void {
  cache.set(key, value);
}

export function invalidateCache(...keys: string[]): void {
  if (keys.length === 0) {
    cache.clear();
    return;
  }
  for (const key of keys) {
    cache.delete(key);
  }
}
