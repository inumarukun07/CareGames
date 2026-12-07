'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { GameEvent, Snapshot } from './model';

function canPlay(state: Snapshot, event: GameEvent) {
  if (state.event?.id !== event.id) return false;
  if (event.type === 'sold') return state.phase === 'SOLD' && state.mode === 'LIVE';
  if (event.type === 'opening') return (state.phase === 'READY' || state.phase === 'LIVE') && state.mode === 'LIVE';
  return event.type === 'closing' && state.phase === 'FINISHED' && state.mode === 'SUMMARY';
}

export function useSnapshot<T extends Snapshot>(url: string, trackEvents = false) {
  const current = useRef<T | null>(null);
  const network = useRef(false);
  const [state, setState] = useState<T | null>(null);
  const [connected, setConnected] = useState(false);
  const [unauthorized, setUnauthorized] = useState(false);
  const [event, setEvent] = useState<GameEvent | null>(null);

  const accept = useCallback((next: T, poll = false) => {
    const previous = current.current;
    if (previous && next.version <= previous.version) return;
    if (trackEvents && poll) {
      const incoming = next.event;
      if (previous && network.current && incoming && previous.event?.id !== incoming.id && canPlay(next, incoming)) {
        setEvent(incoming);
      } else {
        setEvent(active => active && canPlay(next, active) ? active : null);
      }
    }
    current.current = next;
    setState(next);
  }, [trackEvents]);

  const invalidate = useCallback(() => {
    network.current = false;
    setConnected(false);
    setEvent(null);
  }, []);

  useEffect(() => {
    const life = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    let request: AbortController | undefined;
    let lastResponse = 0;
    async function poll() {
      request = new AbortController();
      const timeout = setTimeout(() => request?.abort(), 2500);
      try {
        const response = await fetch(url, { cache: 'no-store', signal: request.signal });
        if (life.signal.aborted) return;
        if (response.status === 401) {
          current.current = null;
          setState(null);
          setUnauthorized(true);
          invalidate();
        } else {
          if (!response.ok) throw new Error('State unavailable');
          const next: T = await response.json();
          if (life.signal.aborted) return;
          const received = Date.now();
          if (received - lastResponse > 3000) network.current = false;
          accept(next, true);
          lastResponse = received;
          network.current = true;
          setUnauthorized(false);
          setConnected(true);
        }
      } catch {
        if (!life.signal.aborted) invalidate();
      } finally {
        clearTimeout(timeout);
        if (!life.signal.aborted) timer = setTimeout(poll, 600);
      }
    }
    void poll();
    window.addEventListener('offline', invalidate);
    return () => {
      life.abort();
      request?.abort();
      clearTimeout(timer);
      window.removeEventListener('offline', invalidate);
    };
  }, [accept, invalidate, url]);

  return { state, connected, unauthorized, accept, invalidate, event };
}
