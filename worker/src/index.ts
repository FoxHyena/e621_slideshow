/**
 * The Worker's entry: only the default export, so `wrangler dev` and the runtime see nothing else
 * (the handler and its helpers live in handler.ts, where the tests import them).
 */
import type { Env } from "./env";
import { makeHandler } from "./handler";

const handle = makeHandler((input, init) => fetch(input, init));
export default {
  fetch: (req: Request, env: Env) => handle(req, env),
};
