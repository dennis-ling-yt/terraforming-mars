import {isValidElement} from 'react';

function plain(value: object) {
  const type = Object.getPrototypeOf(value);
  return type === Object.prototype || type === null;
}

// Whether two values hold the same data. Functions, refs and other live objects must be the same object.
export function same(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b) return false;
  if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length && a.every((item, i) => same(item, b[i]));
  if (Array.isArray(b) || !plain(a) || !plain(b) || 'current' in a) return false;
  if (isValidElement(a)) return isValidElement(b) && a.type === b.type && a.key === b.key && same(a.props, b.props);
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length &&
    keys.every(key => Object.hasOwn(b, key) && same(Reflect.get(a, key), Reflect.get(b, key)));
}

// The name a list item keeps when others are added or removed before it.
function key(item: unknown) {
  if (!item || typeof item !== 'object') return;
  const {id, name, color} = item as {id?: unknown; name?: unknown; color?: unknown};
  return id ?? name ?? color;
}

// Returns `next`, with each part that has not changed since `previous` as the same object it was.
// A component that depends only on such a part has nothing to render.
export function share<T>(previous: unknown, next: T): T {
  if (Object.is(previous, next) || typeof previous !== 'object' || typeof next !== 'object' || !previous || !next) return next;
  if (Array.isArray(next)) {
    if (!Array.isArray(previous)) return next;
    const known = new Map(previous.map(item => [key(item), item]));
    const items = next.map((item, i) => share(key(item) === undefined ? previous[i] : known.get(key(item)), item));
    return (items.length === previous.length && items.every((item, i) => Object.is(item, previous[i])) ? previous : items) as T;
  }
  if (Array.isArray(previous) || !plain(previous) || !plain(next)) return next;
  const keys = Object.keys(next);
  let unchanged = keys.length === Object.keys(previous).length;
  const result: Record<string, unknown> = {};
  for (const name of keys) {
    const before: unknown = Object.hasOwn(previous, name) ? Reflect.get(previous, name) : undefined;
    const value = share(before, Reflect.get(next, name));
    if (!Object.is(value, before) || !Object.hasOwn(previous, name)) unchanged = false;
    result[name] = value;
  }
  return (unchanged ? previous : result) as T;
}
