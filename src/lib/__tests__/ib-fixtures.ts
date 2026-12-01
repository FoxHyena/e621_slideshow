import type { IbFileRaw, IbSubmissionRaw } from "@/lib/ib/adapt";

/** Synthetic Inkbunny replies (no real art, made-up hosts and names; ENGINEERING §9). */
export const M = "https://sf.ib.metapix.net";

/** What Inkbunny sends a viewer it won't show a submission to: the file without its URLs (the flags alone don't block). */
export const unsent = (n = 0) => [file(n, { file_url_full: null, file_url_screen: null })];

export function file(n: number, over: Partial<IbFileRaw> = {}): IbFileRaw {
  return {
    file_url_screen: `${M}/files/screen/1/${n}_x_page${n}.jpg`,
    file_url_full: `${M}/files/full/1/${n}_x_page${n}.png`,
    screen_size_x: "920",
    screen_size_y: "690",
    full_size_x: "2400",
    full_size_y: "1800",
    mimetype: "image/png",
    submission_file_order: String(n),
    full_file_md5: `md5full${n}`,
    thumbnail_url_huge_noncustom: `${M}/thumbnails/huge/1/${n}_x_noncustom.jpg`,
    thumb_huge_noncustom_x: "300",
    thumb_huge_noncustom_y: "225",
    ...over,
  };
}

export function submission(id: number, over: Partial<IbSubmissionRaw> = {}): IbSubmissionRaw {
  return {
    submission_id: String(id),
    username: "Some_Artist",
    title: `Made-up title ${id}`,
    create_datetime: "2026-11-29 22:51:15.375861+00",
    last_file_update_datetime: "2026-11-29 22:51:15.375861+00",
    rating_id: "0",
    favorite: "f",
    favorites_count: "6",
    hidden: "f",
    friends_only: "f",
    guest_block: "f",
    pagecount: "1",
    keywords: [{ keyword_name: "red fox" }, { keyword_name: "Digital Art" }],
    files: [file(0)],
    user_icon_url_large: `${M}/usericons/large/1/someone.png`,
    ...over,
  };
}
