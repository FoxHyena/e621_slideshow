// The shell in the root layout renders every screen (src/nav/routes.ts parses this URL); this file only
// gives it a real response, so a reload doesn't 404. A build without Inkbunny has no such page: the shell says so.
export default function Page() {
  return null;
}
