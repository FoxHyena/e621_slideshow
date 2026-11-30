import { notFound } from "next/navigation";
import { IbCheck } from "./IbCheck";

/**
 * Gate 0's throwaway check page (docs/inkbunny/GOAL.md Phase 2 step 6): the owner signs in to
 * Inkbunny through the app's /ib routes and hearts one post. Development and Vercel previews only
 * (previews sit behind Vercel Authentication; there the test runs from Vercel, as production will:
 * TESTING Q8). Never production. Deleted in Phase 6.
 */
export default function Page() {
  if (process.env.NODE_ENV !== "development" && process.env.VERCEL_ENV !== "preview") notFound();
  return <IbCheck />;
}
