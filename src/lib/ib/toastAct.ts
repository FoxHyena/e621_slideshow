import { LogIn } from "lucide-react";
import { getNav } from "@/nav/history";
import { IB_SIGN_IN_SHEET } from "@/nav/routes";
import { act } from "@/shell/toastLook";

/** The Inkbunny session toasts' action: "Sign in again" opens the sign-in sheet. Its glyph is here, in the chunk, not in the first load's toast look. */
export const signInAgain = () => act("Sign in again", () => getNav().openSheet(IB_SIGN_IN_SHEET), LogIn);
