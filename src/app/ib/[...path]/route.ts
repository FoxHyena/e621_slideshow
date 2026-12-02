import { handle } from "@/server/ib/route";

/**
 * `POST /ib/api/<script>.php` and `POST /ib/web/{login,fav,watch,logout}`: Inkbunny through the app
 * (src/server/ib/handler.ts, PLAN §3b). One route, so every path shares one set of limiters.
 */
// Above handler.ts HARD_MS plus one fetch in flight, so the app always gets the handler's own answer.
export const maxDuration = 300;
export const POST = handle;
