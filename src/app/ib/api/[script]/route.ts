import { handle } from "@/server/ib/route";

/** `POST /ib/api/<script>.php`: Inkbunny's API, through the app (src/server/ib/handler.ts). */
export const maxDuration = 60;
export const POST = handle;
