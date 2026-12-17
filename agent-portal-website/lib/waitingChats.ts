import { useEffect, useSyncExternalStore } from "react";
import axios from "axios";

/**
 * How many website visitors are waiting to talk to a person (AI Management).
 *
 * Kept outside React because every admin page mounts its own sidebar: the last
 * count survives page changes, and AI Management can update the badge the moment
 * its own list knows better.
 */

const REFRESH_MS = 15000;
let count = 0;
const listeners = new Set<() => void>();

export function setWaitingChats(next: number) {
  if (next === count) return;
  count = next;
  listeners.forEach((notify) => notify());
}

const subscribe = (notify: () => void) => {
  listeners.add(notify);
  return () => { listeners.delete(notify); };
};

/** Pass a token only for users who can open AI Management; null = always 0. */
export function useWaitingChats(token: string | null): number {
  const current = useSyncExternalStore(subscribe, () => count, () => 0);

  useEffect(() => {
    if (!token) return;
    let alive = true;
    const refresh = async () => {
      try {
        const res = await axios.post("/api/ai/conversations/waiting", { token });
        if (alive) setWaitingChats(res.data.waiting || 0);
      } catch {
        // Keep the last count; the next refresh will correct it
      }
    };
    refresh();
    const timer = setInterval(refresh, REFRESH_MS);
    return () => { alive = false; clearInterval(timer); };
  }, [token]);

  return token ? current : 0;
}
