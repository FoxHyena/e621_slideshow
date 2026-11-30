import { notFound } from "next/navigation";
import { IbCheck } from "./IbCheck";

/**
 * Gate 0's throwaway check page (docs/inkbunny/GOAL.md Phase 2 step 6): the owner signs in to
 * Inkbunny through the Worker and hearts one post. Development only; deleted in Phase 6.
 */
export default function Page() {
  if (process.env.NODE_ENV !== "development") notFound();
  return <IbCheck />;
}
