import { handle } from "@/server/ib/route";

/** `POST /ib/web/{login,fav,logout}`: Inkbunny's website sign-in and heart (src/server/ib/handler.ts). */
export const maxDuration = 60;
export const POST = handle;
