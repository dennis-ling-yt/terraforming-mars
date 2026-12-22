// Web preview only. The native implementation is resolved on iOS.
type Device = {token: string; environment: string; bundleId: string};
export async function permissionDenied() { return false; }
export async function authorizedDevice(): Promise<Device | null> {
  return null;
}
export async function register(): Promise<Device> {
  throw new Error('Use the iPhone app to enable turn alerts.');
}
export function listen(_tap: (table: string) => void): () => void {
  return () => {};
}
export function watchDevice(_update: (device: Device | null) => Promise<unknown>): () => void {
  return () => {};
}
