import {request, RequestFailure} from './client.ts';

export function retryDelay(failures: number) {
  return Math.min(15000, 1000 * 2 ** failures);
}

// Only a successful read advances the marker. Rechecking that snapshot closes
// the gap between the server reading a view and the phone starting its wait.
export function followChanges(
  token: string,
  id: string | undefined,
  marker: string | undefined,
  catchUp: boolean,
  read: (signal: AbortSignal, recovering: boolean) => Promise<string | undefined | null>,
  expired: (error: RequestFailure) => void,
  delayed?: (late: boolean) => void,
) {
  const controller = new AbortController();
  const {signal} = controller;
  let timer: ReturnType<typeof setTimeout>;
  let failures = 0;
  let quickReplies = 0;
  let recovering = false;
  let lastRead = Date.now();
  function schedule(job: () => void, delay: number) {
    if (!signal.aborted) timer = setTimeout(job, delay);
  }
  function failed(error: unknown) {
    if (signal.aborted) return;
    recovering = true;
    if (error instanceof RequestFailure && error.status === 401) expired(error);
    else {
      delayed?.(true);
      schedule(refresh, retryDelay(failures++));
    }
  }
  async function refresh(changed = false) {
    try {
      const next = await read(signal, recovering);
      if (signal.aborted) return;
      delayed?.(false);
      if (next === null) return;
      recovering = false;
      quickReplies = 0;
      lastRead = Date.now();
      if (changed && marker && next === marker) {
        schedule(check, retryDelay(failures++));
        return;
      }
      if (marker !== next) failures = 0;
      marker = next;
      void check();
    } catch (error) {
      failed(error);
    }
  }
  async function check() {
    if (!marker) return schedule(refresh, 15000);
    const start = Date.now();
    try {
      const result = await request<{changed: boolean}>(token, '/changes', {id, marker}, signal);
      if (signal.aborted) return;
      const elapsed = Date.now() - start;
      if (result.changed || (!id && Date.now() - lastRead >= 90000)) {
        void refresh(result.changed);
      } else if (elapsed < 1000) {
        // A delayed canceled request can displace a healthy wait after recovery.
        schedule(check, retryDelay(quickReplies++));
      } else {
        quickReplies = 0;
        failures = 0;
        void check();
      }
    } catch (error) {
      if (error instanceof RequestFailure && error.status === 404) schedule(refresh, 15000);
      else if (error instanceof RequestFailure && error.status === 429 && failures < 4) {
        schedule(check, retryDelay(failures++));
      } else failed(error);
    }
  }
  if (catchUp) void refresh();
  else void check();
  return () => {
    controller.abort();
    clearTimeout(timer);
  };
}
