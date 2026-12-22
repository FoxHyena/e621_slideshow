/**
 * `toast()` without Sonner in the first load (ENGINEERING.md §5, the JS budget): Sonner and its
 * Toaster come in their own chunk once the page is idle, or at the first toast if that is sooner.
 * A toast asked for before the Toaster is on the page waits for it (Sonner drops toasts made
 * before its Toaster mounts), and toasts keep the order they were asked in. If the chunk can't
 * come, toasts wait and the next one tries again.
 */
type Sonner = typeof import("sonner");
type Args = Parameters<Sonner["toast"]>;

let resolve: ((m: Sonner) => void) | null = null;
const mounted = new Promise<Sonner>((r) => (resolve = r));
let wanted = false;
let want: (() => void) | null = null;

/** The Shell fetches the Toaster on this: at once if a toast was asked for already, and again at each toast until it's on the page. */
export function onToastWanted(mount: () => void): () => void {
  want = mount;
  if (wanted) mount();
  return () => {
    if (want === mount) want = null;
  };
}

/** The Toaster is on the page: queued toasts show, and later ones go straight through. */
export function toasterMounted(m: Sonner) {
  resolve?.(m);
  resolve = null;
}

function run(show: (m: Sonner) => void) {
  if (resolve) {
    wanted = true;
    want?.();
  }
  void mounted.then(show);
}

export const toast = Object.assign((...a: Args): void => run((m) => void m.toast(...a)), {
  error: (...a: Args): void => run((m) => void m.toast.error(...a)),
  /** Takes a toast away by its id; nothing to load when none was ever asked for. */
  dismiss: (id: string): void => void ((wanted || !resolve) && mounted.then((m) => m.toast.dismiss(id))),
});
