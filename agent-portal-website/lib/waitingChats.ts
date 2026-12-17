import { useEffect, useSyncExternalStore } from "react";
import axios from "axios";

/**
 * Counts shown as badges in the sidebar.
 *
 * Kept outside React because every admin page mounts its own sidebar: the last
 * count survives page changes, and a page can update its badge the moment its
 * own list knows better.
 */
function waitingCounter(url: string, refreshMs: number) {
  let count = 0;
  const listeners = new Set<() => void>();

  const set = (next: number) => {
    if (next === count) return;
    count = next;
    listeners.forEach((notify) => notify());
  };
  const subscribe = (notify: () => void) => {
    listeners.add(notify);
    return () => { listeners.delete(notify); };
  };

  const useCount = (token: string | null): number => {
    const current = useSyncExternalStore(subscribe, () => count, () => 0);

    useEffect(() => {
      if (!token) return;
      let alive = true;
      const refresh = async () => {
        try {
          const res = await axios.post(url, { token });
          if (alive) set(res.data.waiting || 0);
        } catch {
          // Keep the last count; the next refresh will correct it
        }
      };
      refresh();
      const timer = setInterval(refresh, refreshMs);
      return () => { alive = false; clearInterval(timer); };
    }, [token]);

    return token ? current : 0;
  };

  return { set, useCount };
}

// Website visitors waiting to talk to a person (AI Management)
const chats = waitingCounter("/api/ai/conversations/waiting", 15000);
// Tickets nobody has taken (Support Tickets). The server reads them about once a minute.
const tickets = waitingCounter("/api/tickets/waiting", 60000);

export const setWaitingChats = chats.set;
export const setWaitingTickets = tickets.set;

/** Pass a token only for users who can open the module; null = always 0. */
export const useWaitingChats = chats.useCount;
export const useWaitingTickets = tickets.useCount;
