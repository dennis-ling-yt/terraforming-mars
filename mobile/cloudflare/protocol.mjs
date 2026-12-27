import {GameError} from '../src/game.ts';

export function check(condition, message, status = 400) {
  if (!condition) throw new GameError(status, message);
}

// Older clients can still play ordinary games, but cannot answer a rankPack prompt.
export function requireRanking(supported) {
  check(supported === true, 'Update Terraformars to play a Stack Ranking game.', 409);
}

// Pass only expected public validation failures across the RPC boundary.
export async function respond(fn) {
  try {
    return {status: 200, data: await fn()};
  } catch (error) {
    if (error instanceof GameError) return {status: error.status, data: {message: error.message}};
    return {status: 500, data: {message: 'Could not confirm the change. Refresh before trying again.'}};
  }
}

export function unwrap(result) {
  if (result.status !== 200) throw new GameError(result.status, result.data.message);
  return result.data;
}
