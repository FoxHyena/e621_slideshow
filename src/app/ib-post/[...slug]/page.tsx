// The shell in the root layout renders every screen (src/nav/routes.ts parses this URL); this file only
// gives it a real response, so a reload doesn't 404. A build without Inkbunny answers it too: the shell
// shows "Inkbunny isn't available on this site yet" (docs/inkbunny/UX.md §13).
export default function Page() {
  return null;
}
