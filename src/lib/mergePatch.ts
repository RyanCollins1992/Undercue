// JSON merge patches (RFC 7396), used to send only the settings that changed.
// In a patch, objects are merged key by key, null removes a key, and anything
// else (including arrays) replaces the old value. Settings never store null, so
// "removed" and "undefined" mean the same thing: use the default.

type Obj = Record<string, unknown>;

const isObject = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

// Defines the key on the object itself, so "__proto__" is stored as data.
function put(o: Obj, key: string, value: unknown) {
  Object.defineProperty(o, key, { value, enumerable: true, writable: true, configurable: true });
}

function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((x, i) => same(x, b[i]));
  if (isObject(a) && isObject(b)) {
    const ka = Object.keys(a).filter(k => a[k] !== undefined), kb = Object.keys(b).filter(k => b[k] !== undefined);
    return ka.length === kb.length && ka.every(k => same(a[k], b[k]));
  }
  return false;
}

/** The patch that turns `before` into `after`. Empty when nothing changed. */
export function makeMergePatch(before: unknown, after: unknown): Obj {
  const b = isObject(before) ? before : {};
  const a = isObject(after) ? after : {};
  const patch: Obj = {};
  for (const key of Object.keys(b)) {
    if (b[key] !== undefined && (a[key] === undefined || a[key] === null)) put(patch, key, null);
  }
  for (const key of Object.keys(a)) {
    const value = a[key];
    if (value === undefined || value === null) continue;
    const old = b[key];
    if (isObject(value) && isObject(old)) {
      const sub = makeMergePatch(old, value);
      if (Object.keys(sub).length) put(patch, key, sub);
    } else if (!same(old, value)) {
      put(patch, key, value);
    }
  }
  return patch;
}

/** Applies `patch` to a copy of `target` (the browser preview's store uses this). */
export function applyMergePatch(target: unknown, patch: unknown): unknown {
  if (!isObject(patch)) return structuredClone(patch);
  const out: Obj = isObject(target) ? structuredClone(target) : {};
  for (const key of Object.keys(patch)) {
    const value = patch[key];
    if (value === null) delete out[key];
    else put(out, key, applyMergePatch(Object.prototype.hasOwnProperty.call(out, key) ? out[key] : undefined, value));
  }
  return out;
}
