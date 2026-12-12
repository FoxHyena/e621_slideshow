// ==UserScript==
// @name         e621 Slideshow button
// @namespace    https://e621.cumdump.dog/
// @version      1.3.0
// @description  Adds eLicks21 buttons to e621: under the search box to play the search, and on a post to open it, in eLicks21 (e621.cumdump.dog).
// @match        https://e621.net/*
// @match        https://e926.net/*
// @grant        none
// @run-at       document-end
// @downloadURL  https://e621.cumdump.dog/e621-slideshow.user.js
// @updateURL    https://e621.cumdump.dog/e621-slideshow.user.js
// ==/UserScript==

/*
 * Install
 *   1. Add a userscript manager to your browser:
 *      - Chrome, Edge, Brave, Firefox: Violentmonkey (https://violentmonkey.github.io/)
 *        or Tampermonkey (https://www.tampermonkey.net/)
 *      - Safari (Mac, iPhone, iPad): the free "Userscripts" app from the App Store,
 *        then turn it on in Safari > Settings > Extensions
 *   2. Chrome, Edge, Brave only: open chrome://extensions, click Details on the manager,
 *      and turn on "Allow User Scripts" (older versions: turn on Developer mode instead).
 *      Without this the script installs but never runs.
 *   3. Open https://e621.cumdump.dog/e621-slideshow.user.js; the manager shows an install page.
 *   4. Click Install, then reload any e621 page.
 *   The manager checks that same URL for updates.
 *
 *   No button? Click the manager's toolbar icon on an e621 page: this script should be
 *   listed and switched on. If the list is empty, recheck step 2.
 *
 * Use
 *   ▶ eLicks21 plays what's in the search box (or the pool you're on), the same posts
 *   e621 shows, in your saved slideshow style and speed.
 *   On a post's page, ▶ Open in eLicks21 opens that post there; the search button stays
 *   when the page came from a search (▶ Play search in eLicks21).
 *
 * Editing: bump @version on every change, or installed copies won't update. @name stays
 * "e621 Slideshow button" (the app's old name): managers know the script by it, so renaming it
 * could leave installed copies behind.
 */

(() => {
  "use strict";

  const SITE = "https://e621.cumdump.dog/";
  const ID = "e6ss-slideshow";
  const POST_ID = "e6ss-post";
  if (document.getElementById(ID) || document.getElementById(POST_ID)) return;

  const input =
    document.querySelector('form.post-search-form [name="tags"]') ||
    document.querySelector('#search-box [name="tags"]') ||
    document.querySelector('form[action="/posts"] [name="tags"]');
  // a post's own page: /posts/<id>
  const postMatch = location.pathname.match(/^\/posts\/(\d+)\/?$/);

  /** What the slideshow should play: the search box, else the page's own query, else the pool. */
  function currentTags() {
    const typed = input ? input.value.trim() : "";
    if (typed) return typed;
    const params = new URLSearchParams(location.search);
    const fromUrl = (params.get("tags") || params.get("q") || "").trim();
    if (fromUrl) return fromUrl;
    const pool = location.pathname.match(/^\/pools\/(\d+)/);
    return pool ? `pool:${pool[1]}` : "";
  }

  function slideshowUrl() {
    const tags = currentTags().split(/\s+/).filter(Boolean).join(" ");
    return tags ? `${SITE}?${new URLSearchParams({ tags })}` : SITE;
  }

  function button(id, text, title, href) {
    const a = document.createElement("a");
    a.id = id;
    a.textContent = text;
    a.title = title;
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    a.href = href;
    Object.assign(a.style, {
      display: "block",
      margin: "6px 0",
      padding: "4px 8px",
      borderRadius: "4px",
      background: "#fcb328",
      color: "#152f56",
      fontWeight: "bold",
      textAlign: "center",
      textDecoration: "none",
    });
    return a;
  }

  const form = input && input.closest("form");
  const anchor = input ? (form && form.closest("section.post-search, #search-box")) || form || input : null;
  /** Under the search box, each after the last; a post page without one puts it over the picture. */
  let last = anchor;
  function place(el) {
    if (last) last.insertAdjacentElement("afterend", el);
    else {
      const spot = document.querySelector("#image-and-nav") || document.querySelector("#image-container");
      if (!spot) return;
      spot.insertAdjacentElement("beforebegin", el);
    }
    last = el;
  }

  if (postMatch) place(button(POST_ID, "▶ Open in eLicks21", "Open this post in eLicks21", `${SITE}post/${postMatch[1]}`));

  if (!input) return;
  // On a post's page the search button is only for a search to go back to (its ?q=, or one typed).
  const onPost = !!postMatch;
  const play = button(ID, onPost ? "▶ Play search in eLicks21" : "▶ eLicks21", "Play this search in eLicks21", slideshowUrl());
  const show = () => (play.style.display = !onPost || currentTags() ? "block" : "none");
  show();
  // Keep the link in step with the box, so middle-click and copy-link work too.
  const refresh = () => {
    play.href = slideshowUrl();
    show();
  };
  input.addEventListener("input", refresh);
  play.addEventListener("mousedown", refresh);
  play.addEventListener("focus", refresh);
  place(play);
})();
