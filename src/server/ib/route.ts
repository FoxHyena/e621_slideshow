import { connection } from "next/server";
import { makeHandler } from "./handler";
import { serverEnv } from "./server-env";

const handler = makeHandler((input, init) =>
  fetch(input, { ...init, cache: "no-store" }),
);

/** The route handlers' POST: always at request time, never cached. */
export async function handle(req: Request): Promise<Response> {
  await connection();
  return handler(req, serverEnv());
}
