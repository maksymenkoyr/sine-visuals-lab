/**
 * Whether a setting's graph (deviceMenu.ts's buildOutputGraph) shades what the
 * Master card's Expansion moved. Off until switched on by the button on a
 * graph, then on for every graph on this device: it's how you like to read
 * the panel and changes nothing a scene draws, so it's one of
 * src/net/syncedStores.ts's PRIVATE_KEYS. Same in-memory-cache-over-localStorage
 * pattern as deskPref.ts.
 */

const STORAGE_KEY = "vibe.graphExpansion";

function loadInitial(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

let cache = loadInitial();

export function getGraphExpansion(): boolean {
  return cache;
}

export function setGraphExpansion(next: boolean): void {
  cache = next;
  try {
    localStorage.setItem(STORAGE_KEY, next ? "1" : "0");
  } catch {
    // Not fatal — the choice just won't persist across reloads.
  }
}
