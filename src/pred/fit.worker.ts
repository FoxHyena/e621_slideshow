/** Fits off the page's own thread, so a scroll never waits for one. */
import { runFit, type Ask } from "./runFit";

self.onmessage = (e: MessageEvent<{ n: number; ask: Ask }>) => {
  const { n, ask } = e.data;
  try {
    self.postMessage({ n, got: runFit(ask) });
  } catch (err) {
    self.postMessage({ n, failed: String(err) });
  }
};
