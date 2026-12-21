// The launch frame: the app as it last looked, drawn before any of the web app's code has
// loaded. The page saves a copy of its DOM as it's left (@-/com.leonsilicon.zami.plugins,
// launch.ts), the shell keeps it (launch-store.ts) and serves it, in a script of its own that
// follows the bootstrap (native.ts), to the next launch's page, so the first frame the
// WebView paints is already the app, with a composer that takes typing and a tab bar that
// takes a tap. The app takes over once its
// own shell has drawn the same thing underneath, and carries over what was typed and the
// tab that was chosen.
//
// A launch that restores an account always draws one. When the page isn't what this launch
// opens on (another account's, another width's, a home that changed), it draws the page's
// chrome alone: the tab bar, which every launch of an account opens with.
//
// Like the bootstrap it follows, this is plain ES2017 in a string: it runs in the page.
// __tests__/launch-frame.test.ts runs it against a DOM.

/** The largest page the shell keeps (UTF-16 units of its JSON). */
export const MAX_LAUNCH_PAGE_LENGTH = 3_000_000;

/**
 * The function that draws a saved launch page, which is its one argument (or null). The page
 * always hears of it: `launchDrawn` once a frame has painted, `launchUndrawn` without one.
 */
export const LAUNCH_FRAME_SOURCE = String.raw`(function (page) {
  "use strict";
  var shell = window.__zamiShell;
  if (!shell || window.__zamiLaunch) return;

  // What every launch of an account opens with, marked in the copy (launch-page.ts), and
  // its tabs.
  var CHROME = "data-zami-launch-chrome";
  var TAB = "data-zami-tab";
  var HIDDEN = "data-zami-launch-hidden";

  // The shell covers the web view until it's told what this launch shows: a frame, once it
  // has painted, or none, and then the page as soon as it has loaded.
  function undrawn() {
    shell.post({ type: "zami", event: "launchUndrawn" });
  }

  if (!page || typeof page.html !== "string") return undrawn();
  function mark(step) {
    try {
      performance.mark("zami-launch:" + step);
    } catch (error) {}
  }

  // How much of the page this launch opens on: all of it ("page") for the account it was
  // saved for, at the same width, with the same home registered (and not past its time);
  // otherwise its chrome ("chrome"). Nothing (null) when no account is restored: the
  // sign-in form has no tab bar.
  function fit() {
    try {
      var parameters = new URLSearchParams(location.search);
      if (parameters.has("add") || parameters.has("state")) return null;
      var registry = JSON.parse(localStorage.getItem("matrix_accounts") || "null");
      if (!registry || !registry.activeUserId) return null;
      if (page.chrome || registry.activeUserId !== page.userId) return "chrome";
      if (Math.abs(page.width - window.innerWidth) > 1) return "chrome";
      if (typeof page.until === "number" && page.until <= Date.now()) return "chrome";
      var homes = JSON.parse(localStorage.getItem("zami_home") || "{}") || {};
      return JSON.stringify(homes[page.userId] || null) === page.homeKey ? "page" : "chrome";
    } catch (error) {
      return null;
    }
  }

  function text(composer) {
    return composer ? composer.innerText.replace(/\n$/, "") : "";
  }

  // Leaves the chrome under "node" and takes the rest out of sight. What's taken keeps its
  // box, so the chrome stays where it is. With "empty" it loses its contents too: another
  // account's page isn't put in this one's document.
  function strip(node, empty) {
    var found = false;
    var children = Array.prototype.slice.call(node.children);
    for (var i = 0; i < children.length; i++) {
      var child = children[i];
      if (child.hasAttribute(CHROME)) found = true;
      else if (child.querySelector("[" + CHROME + "]")) found = strip(child, empty) || found;
      else if (child.tagName !== "STYLE" && !child.hasAttribute(HIDDEN)) {
        child.setAttribute(HIDDEN, child.style.visibility || "");
        child.style.visibility = "hidden";
        if (empty) child.textContent = "";
      }
    }
    return found;
  }
  function restore(node) {
    var hidden = node.querySelectorAll("[" + HIDDEN + "]");
    for (var i = 0; i < hidden.length; i++) {
      hidden[i].style.visibility = hidden[i].getAttribute(HIDDEN) || "";
      hidden[i].removeAttribute(HIDDEN);
    }
  }
  // Where the page was, the chrome's own colour ("on"), or the page's again.
  var behind = null;
  function blank(node, on) {
    var chrome = node.querySelector("[" + CHROME + "]");
    var holder = chrome && chrome.parentElement;
    if (!holder || typeof page.chromeBackground !== "string") return;
    if (on && behind === null) {
      behind = holder.style.backgroundColor || "";
      holder.style.backgroundColor = page.chromeBackground;
    } else if (!on && behind !== null) {
      holder.style.backgroundColor = behind;
      behind = null;
    }
  }

  var settled = false;
  function draw() {
    if (settled || !document.body) return;
    settled = true;
    try {
      if (!frame()) undrawn();
    } catch (error) {
      if (window.__zamiLaunch) window.__zamiLaunch.dismiss(false);
      undrawn();
    }
  }

  // Draws the frame; false if this launch has none.
  function frame() {
    var fits = fit();
    if (!fits) return false;

    var content = document.createElement("div");
    content.innerHTML = page.html;
    // Without the page, there must be chrome to draw.
    if (fits === "chrome") {
      if (!strip(content, true)) return false;
      blank(content, true);
    }

    var element = document.createElement("div");
    element.setAttribute("data-zami-launch", fits);
    element.setAttribute("aria-busy", "true");
    // Under the layers plugins add, over everything of the app.
    element.style.cssText = "position:fixed;inset:0;z-index:2147482000;contain:strict;";

    var root = document.documentElement;
    Object.keys(page.rootAttributes || {}).forEach(function (name) {
      if (!root.hasAttribute(name)) root.setAttribute(name, page.rootAttributes[name]);
    });
    // The colour the shell draws around the web view, which the document has as Zam's
    // default until the app's theme has loaded.
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta && typeof page.themeColor === "string") meta.setAttribute("content", page.themeColor);
    var loaded = {};
    var links = document.querySelectorAll('link[rel~="stylesheet"]');
    for (var i = 0; i < links.length; i++) loaded[new URL(links[i].href, location.href).pathname] = true;
    (page.stylesheets || []).forEach(function (href) {
      if (loaded[href]) return;
      var link = document.createElement("link");
      link.rel = "stylesheet";
      link.href = href;
      document.head.appendChild(link);
    });
    (page.styles || []).forEach(function (css) {
      var style = document.createElement("style");
      style.textContent = css;
      element.appendChild(style);
    });
    while (content.firstChild) element.appendChild(content.firstChild);
    // It's all in the document now: its text would otherwise be kept for as long as the page is.
    page.html = "";
    page.styles = [];

    // What was scrolled is put where it was. The page is laid out more than once before
    // it's seen (its stylesheets load, then its images), so this is done again after each,
    // until a finger moves it.
    var scrolled = element.querySelectorAll("[data-zami-launch-scroll]");
    var moved = false;
    function place() {
      if (moved) return;
      for (var k = 0; k < scrolled.length; k++) {
        var parts = (scrolled[k].getAttribute("data-zami-launch-scroll") || "").split(",");
        scrolled[k].scrollLeft = Number(parts[1]) || 0;
        // The app opens a room at its newest message, so that's where a timeline that was
        // there is put, whatever the window's height is now.
        scrolled[k].scrollTop = parts[2] ? scrolled[k].scrollHeight : Number(parts[0]) || 0;
      }
    }
    ["touchstart", "wheel"].forEach(function (type) {
      element.addEventListener(type, function () { moved = true; }, { capture: true, passive: true });
    });
    window.addEventListener("load", place);

    var images = element.querySelectorAll("img");
    for (var j = 0; j < images.length; j++) {
      images[j].addEventListener("load", place);
      images[j].addEventListener("error", function (event) {
        event.target.style.visibility = "hidden";
      });
    }

    var composer =
      fits === "page" ? element.querySelector('[data-zami-launch-region="composer"] [contenteditable]') : null;
    if (composer) composer.setAttribute("contenteditable", "true");
    var send = fits === "page" ? element.querySelector("[data-zami-launch-send]") : null;
    if (send) send.removeAttribute("disabled");

    var launch = {
      element: element,
      // Whose page it is, and whether only its chrome is drawn.
      userId: page.userId,
      chrome: fits === "chrome",
      composer: composer,
      composerText: text(composer),
      roomId: fits === "page" ? page.roomId : null,
      // The tab that was tapped, if one was: the app opens on it once it has taken over.
      tab: null,
      // The send button was pressed: the app sends what was typed once it has taken over.
      sendRequested: false,
      text: function () { return text(composer); },
      dismiss: dismiss,
    };

    // A tap on a tab marks it, and the page, which is another tab's, gives way to it.
    var current = element.querySelector("[" + CHROME + "] [" + TAB + "][aria-current]");
    var opened = current ? current.getAttribute(TAB) : null;
    function selectTab(button) {
      var id = button.getAttribute(TAB);
      var bar = button.closest("[" + CHROME + "]");
      if (!id || !bar) return;
      var tabs = bar.querySelectorAll("[" + TAB + "]");
      for (var i = 0; i < tabs.length; i++) tabs[i].removeAttribute("aria-current");
      button.setAttribute("aria-current", "page");
      launch.tab = id;
      if (fits !== "page") return;
      if (id === opened) {
        restore(element);
        blank(element, false);
      } else {
        strip(element, false);
        blank(element, true);
        if (composer && document.activeElement === composer) composer.blur();
      }
    }

    // Nothing in the page acts but the composer, its send button and the tabs: no handler
    // came with the copy, and a link mustn't navigate. Its events don't reach the app's
    // listeners.
    ["click", "auxclick", "dblclick", "contextmenu", "submit"].forEach(function (type) {
      element.addEventListener(type, function (event) {
        event.stopPropagation();
        var target = event.target instanceof Element ? event.target : null;
        if (type === "click" && send && target && send.contains(target) && text(composer).trim()) {
          launch.sendRequested = true;
          send.style.opacity = "0.4";
        }
        var tab = type === "click" && target ? target.closest("[" + TAB + "]") : null;
        if (tab) selectTab(tab);
        if (!(target && target.closest("[contenteditable]"))) event.preventDefault();
      }, true);
    });
    ["keydown", "keyup", "keypress", "beforeinput", "input", "paste"].forEach(function (type) {
      element.addEventListener(type, function (event) {
        event.stopPropagation();
        if (type === "keydown" && event.key === "Tab") event.preventDefault();
      });
    });

    document.body.appendChild(element);
    place();

    var dismissed = false;
    // The app takes the frame off itself (launch.ts). If it never gets to, show what did load:
    // later when something was typed, which the app waits longer to take over.
    var fallback = setTimeout(function () {
      if (text(composer) === launch.composerText) dismiss(true);
      else fallback = setTimeout(function () { dismiss(true); }, 30000);
    }, 30000);
    function dismiss(fade) {
      if (dismissed) return;
      dismissed = true;
      clearTimeout(fallback);
      window.removeEventListener("load", place);
      mark("dismissed");
      if (window.__zamiLaunch === launch) window.__zamiLaunch = null;
      if (!fade) {
        element.remove();
        return;
      }
      element.style.pointerEvents = "none";
      element.style.transition = "opacity 120ms ease-out";
      element.style.opacity = "0";
      setTimeout(function () { element.remove(); }, 160);
    }

    window.__zamiLaunch = launch;
    mark("drawn");
    // Once it has painted, the shell shows the web view (it covers it until then). (A frame
    // is drawn once the document's stylesheets have loaded.)
    requestAnimationFrame(function () {
      place();
      requestAnimationFrame(function () {
        place();
        shell.post({ type: "zami", event: "launchDrawn" });
      });
    });
    return true;
  }

  // As soon as there's a body to draw into: the head has been read by then (the build's
  // stylesheets), and the app's stylesheets hold back the first paint until they've loaded.
  if (document.body) draw();
  else {
    var observer = new MutationObserver(function () {
      if (!document.body) return;
      observer.disconnect();
      draw();
    });
    observer.observe(document.documentElement, { childList: true });
    document.addEventListener("DOMContentLoaded", function () {
      observer.disconnect();
      draw();
    });
  }
})`;

/** The script that draws a saved launch page (its JSON), to run after the bootstrap. */
export function launchFrameScript(page: string | null): string {
  return `${LAUNCH_FRAME_SOURCE}(${page ?? "null"});`;
}
