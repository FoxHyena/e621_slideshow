import { notFound } from "next/navigation";
import { IB_WORKER } from "@/lib/ib/worker";

// The shell in the root layout renders every screen (src/nav/routes.ts parses this URL); this file only
// gives it a real response, and a 404 in a build without Inkbunny (docs/inkbunny/ENGINEERING.md §5).
export default function Page() {
  if (!IB_WORKER) notFound();
  return null;
}
