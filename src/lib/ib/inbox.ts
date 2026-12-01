/**
 * Following's Inkbunny inbox and the small pieces that show with it (docs/inkbunny/ENGINEERING.md §3), apart from the core
 * (`index.ts`) so the cold load of a signed-in Inkbunny user doesn't carry the artist, search, comic and sign-in screens too.
 * Reached only through `src/shell/lazy.ts`. The core brings the rest once the page is idle. (Each from its own file: the
 * screens' barrel would pull all of them.)
 */
import "./boot";

export { IbFollowingScreen } from "@/screens/ib/IbFollowing";
export { IbNag, OneSiteBanner, SignInE621Row } from "@/screens/ib/Nags";
export { IbOpenPill } from "@/screens/ib/OpenPill";
export { IbPhotoMark } from "@/screens/ib/PhotoMark";
