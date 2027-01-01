import {refused, request, RequestFailure, type Home, type Table} from './client.ts';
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

  // Called when the service refuses the next game, also when the check ends for another reason.
  onRefused: (id: string) => void;
};

type Result =
  | {kind: 'open'; table: Table; view: PlayerView}
  | {kind: 'source'; view: PlayerView}
  | {kind: 'changed'; count: number; first?: string}
  | {kind: 'blocked'; id: string}
  | {kind: 'refused'; id: string; error: RequestFailure}
  | {kind: 'failed'; source: boolean};

const failed = {kind: 'failed', source: false} as const;

export async function checkNextGame({
  token, account, id, source, first, signal, current, canSwitch, onRefused,
}: Switch): Promise<Result | undefined> {
  const live = () => !signal.aborted && current();
  if (!live()) return;

  // The transport can take until its timeout to acknowledge cancellation.
  const reading = new AbortController();
  const cancelled = new Promise<never>((_, reject) => {
    reading.signal.addEventListener('abort', () => reject(Error('Cancelled')));
  });
  const cancel = () => reading.abort();
  signal.addEventListener('abort', cancel);
  let asked: string | undefined;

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

  function read<T>(path: string, body: object = {}) {
    const answer = Promise.race([request<T>(token, path, body, reading.signal), cancelled]);

    // An earlier answer can end the check before anything waits for this one.
    answer.catch(() => {});
    return answer;
  }

  try {
    // The three reads describe one moment, so no round trip waits for another.
    const reads = {home: read<Home>('/home'), destination: read<PlayerView>('/view', {id: first}), source: read<PlayerView>('/view', {id})};
    reads.destination.catch(error => {
      if (live() && refused(error)) onRefused(first);
    });
    const refresh = async (turn = false) => {
      asked = id;
      let view = await reads.source;

      // The lobby can report a turn that began just after this game was read.
      if (turn && live() && view && stillWaiting(source, view, account)) view = await read<PlayerView>('/view', {id});
      if (!live()) return;
      return view && sourceUpdate(source, view, account) ? {kind: 'source', view} as const : failed;
    };
    const home = await reads.home;
    if (!live()) return;
    const start = lobby(home, source);
    if (start.kind === 'refresh') return await refresh(true);
    if (start.kind !== 'verify') return start;

    asked = first;
    const destination = await reads.destination;
    if (!live()) return;
    if (!destination || !readyDestination(start.table, destination, account)) return failed;
    if (!canSwitch(first, destination)) return {kind: 'blocked', id: first};

    const update = await refresh();
    if (!live()) return;
    if (update?.kind !== 'source') return update;
    if (!stillWaiting(source, update.view, account)) return update;
    const end = lobby(home, update.view, destination);
    if (end.kind === 'verify') return {kind: 'open', table: end.table, view: destination};
    return end.kind === 'refresh' ? update : end;
  } catch (error) {
    if (!live()) return;
    if (error instanceof RequestFailure && error.status === 401) throw error;
    if (asked && refused(error)) return {kind: 'refused', id: asked, error};
    return {kind: 'failed', source: asked === id};
  } finally {
    signal.removeEventListener('abort', cancel);

    // Nothing waits for the other answers any more.
    cancel();
  }
}
