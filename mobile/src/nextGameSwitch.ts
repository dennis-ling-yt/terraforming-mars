import {request, RequestFailure, type Home, type Table} from './client.ts';
import type {PlayerView} from './game.ts';
import {nextGames, readyDestination, sourceTurn, sourceUpdate, stillWaiting} from './nextGame.ts';

type Switch = {
  token: string;
  account: string;
  id: string;
  source: PlayerView;
  first: string;
  signal: AbortSignal;
  current: () => boolean;
  canSwitch: (id: string, view?: PlayerView) => boolean;
};

type Result =
  | {kind: 'open'; table: Table; view: PlayerView}
  | {kind: 'source'; view: PlayerView}
  | {kind: 'changed'; count: number; first?: string}
  | {kind: 'blocked'; id: string}
  | {kind: 'failed'; source: boolean};

const failed = {kind: 'failed', source: false} as const;

export async function checkNextGame({
  token, account, id, source, first, signal, current, canSwitch,
}: Switch): Promise<Result | undefined> {
  const live = () => !signal.aborted && current();
  if (!live()) return;

  // The transport can take until its timeout to acknowledge cancellation.
  let cancel: (() => void) | undefined;
  const cancelled = new Promise<never>((_, reject) => {
    cancel = () => reject(Error('Cancelled'));
    signal.addEventListener('abort', cancel);
  });
  let readingSource = false;

  function lobby(home: Home, waiting: PlayerView, destination?: PlayerView) {
    if (sourceTurn(home, account, id)) return {kind: 'refresh'} as const;
    const queue = nextGames(home, account, id, waiting);
    if (!queue) return failed;
    const target = queue.first;
    if (target && !canSwitch(target, target === first ? destination : undefined)) {
      return {kind: 'blocked', id: target} as const;
    }
    if (target !== first) return {kind: 'changed', ...queue} as const;
    const table = home.games.find(game => game.id === first);
    return table ? {kind: 'verify', table} as const : failed;
  }

  async function refresh() {
    readingSource = true;
    const view = await Promise.race([request<PlayerView>(token, '/view', {id}, signal), cancelled]);
    if (!live()) return;
    return view && sourceUpdate(source, view, account) ? {kind: 'source', view} as const : failed;
  }

  try {
    const home = await Promise.race([request<Home>(token, '/home', {}, signal), cancelled]);
    if (!live()) return;
    const start = lobby(home, source);
    if (start.kind === 'refresh') return await refresh();
    if (start.kind !== 'verify') return start;

    const destination = await Promise.race([request<PlayerView>(token, '/view', {id: first}, signal), cancelled]);
    if (!live()) return;
    if (!destination || !readyDestination(start.table, destination, account)) return failed;
    if (!canSwitch(first, destination)) return {kind: 'blocked', id: first};

    const update = await refresh();
    if (!live()) return;
    if (update?.kind !== 'source') return update;
    if (!stillWaiting(source, update.view, account)) return update;
    if (!canSwitch(first, destination)) return {kind: 'blocked', id: first};

    readingSource = false;
    const latest = await Promise.race([request<Home>(token, '/home', {}, signal), cancelled]);
    if (!live()) return;
    const end = lobby(latest, update.view, destination);
    if (end.kind === 'refresh') return await refresh();
    if (end.kind !== 'verify') return end;
    if (!readyDestination(end.table, destination, account)) return failed;
    return {kind: 'open', table: end.table, view: destination};
  } catch (error) {
    if (!live()) return;
    if (error instanceof RequestFailure && error.status === 401) throw error;
    return {kind: 'failed', source: readingSource};
  } finally {
    if (cancel) signal.removeEventListener('abort', cancel);
  }
}
