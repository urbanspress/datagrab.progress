import { effect, signal } from "../grex/grex.js";
import { parseIconAnimation, playIconAnimation } from "./db-icon-lottie.js";

export const tableIconAccept = ".png,.svg,.gif,.ico,.avi,.mp4,.webm,.json,image/png,image/svg+xml,image/gif,image/x-icon,video/x-msvideo,application/json";
const maxBytes = 2 * 1024 * 1024;
const formats = {
  png: { mime: "image/png", offset: 0, magic: "\x89PNG\r\n\x1a\n" },
  svg: { mime: "image/svg+xml" },
  gif: { mime: "image/gif", offset: 0, magic: "GIF8" },
  ico: { mime: "image/x-icon", offset: 0, magic: "\0\0\x01\0" },
  avi: { mime: "video/x-msvideo", offset: 8, magic: "AVI " },
  mp4: { mime: "video/mp4", offset: 4, magic: "ftyp" },
  webm: { mime: "video/webm", offset: 0, magic: "\x1a\x45\xdf\xa3" },
  json: { mime: "application/json" },
};

function validateSVG(text, win) {
  if (/<\!DOCTYPE|<\?xml-stylesheet/i.test(text)) throw new Error("Choose a self-contained SVG image.");
  const svg = new win.DOMParser().parseFromString(text, "image/svg+xml").documentElement;
  const namespace = "http://www.w3.org/2000/svg";
  const allowed = new Set(["svg", "g", "defs", "symbol", "use", "title", "desc", "metadata", "path",
    "circle", "ellipse", "rect", "polygon", "polyline", "line", "text", "tspan", "linearGradient",
    "radialGradient", "stop", "pattern", "clipPath", "mask", "filter", "feGaussianBlur", "feOffset",
    "feColorMatrix", "feBlend", "feComposite", "feDropShadow", "feMerge", "feMergeNode", "feFlood"]);
  if (svg.localName !== "svg") throw new Error("Choose a valid SVG image.");
  for (const node of [svg, ...svg.querySelectorAll("*")]) {
    if (node.namespaceURI !== namespace || !allowed.has(node.localName)) {
      throw new Error("Choose a self-contained SVG image.");
    }
    for (const { localName, value } of node.attributes) {
      if (/^on/i.test(localName) || localName === "src" || localName === "base" ||
          (localName === "href" && !/^#[\w.:-]+$/.test(value.trim())) ||
          /@import|\\/i.test(value) || [...value.matchAll(/url\(([^)]*)\)/gi)]
            .some(([, ref]) => !/^["']?#[\w.:-]+["']?$/.test(ref.trim()))) {
        throw new Error("SVG icons can only use local shapes and references.");
      }
    }
  }
}

function parseIcon(format, encoded, win) {
  if (!Object.hasOwn(formats, format) || typeof encoded !== "string" || !encoded ||
      encoded.length > Math.ceil(maxBytes / 3) * 4) throw new Error("Choose a supported icon up to 2 MB.");
  const data = atob(encoded);
  if (data.length > maxBytes) throw new Error("Choose a supported icon up to 2 MB.");
  const { mime, magic, offset } = formats[format];
  if (magic && !data.startsWith(magic, offset)) throw new Error("The icon contents do not match the file extension.");
  if (format === "avi" && !data.startsWith("RIFF")) throw new Error("Choose a valid AVI video.");
  if (format === "svg" || format === "json") {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(Uint8Array.from(data, (byte) => byte.charCodeAt(0)));
    if (format === "json") return { mime, animation: parseIconAnimation(text) };
    validateSVG(text, win);
  }
  if (mime.startsWith("video/")) return { mime, data };
  return { mime, src: `data:${mime};base64,${btoa(data)}` };
}

export function createTableIconStore(win, gallery) {
  const icons = new Map();
  const forTable = (connection, schema, table) => {
    const key = `datagrab_table_icon:${JSON.stringify([connection, schema, table])}`;
    if (icons.has(key)) return icons.get(key);
    let stored;
    try {
      const saved = win.localStorage.getItem(key);
      if (saved && saved.length <= Math.ceil(maxBytes / 3) * 4 + 100) {
        const { format, encoded } = JSON.parse(saved);
        stored = parseIcon(format, encoded, win);
      }
    } catch {
      // Unavailable storage or old/corrupt entries fall back to the table badge.
    }
    const icon = signal(stored);
    let localIcon = stored;
    let galleryName = "";
    let galleryURL = "";
    let revision = 0;
    const display = (name, blob) => {
      const next = blob ? win.URL.createObjectURL(blob) : "";
      if (galleryURL) win.URL.revokeObjectURL(galleryURL);
      galleryName = name;
      galleryURL = next;
      icon.set(next ? { src: next } : localIcon);
    };
    const stop = gallery && effect(() => {
      if (!gallery.ready()) return;
      const request = ++revision;
      gallery.getTableUpload(key).then(async ({ name }) => {
        if (!name || request !== revision) return;
        const blob = await gallery.loadUpload(name);
        if (request === revision) display(name, blob);
      }).catch(() => {});
    });
    const entry = {
      icon,
      async upload(file) {
        const format = file.name.split(".").at(-1)?.toLowerCase();
        if (!Object.hasOwn(formats, format) || !file.size || file.size > maxBytes) {
          throw new Error("Choose a supported icon up to 2 MB.");
        }
        const bytes = new Uint8Array(await file.arrayBuffer());
        let data = "";
        for (let offset = 0; offset < bytes.length; offset += 8192) {
          data += String.fromCharCode(...bytes.subarray(offset, offset + 8192));
        }
        const encoded = btoa(data);
        const parsed = parseIcon(format, encoded, win);
        ++revision;
        if (gallery?.ready()) await gallery.setTableUpload(key, "");
        try {
          win.localStorage.setItem(key, JSON.stringify({ format, encoded }));
        } catch {
          throw new Error("Local icon storage is full or unavailable. Clear an icon and try again.");
        }
        localIcon = parsed;
        display("", null);
      },
      async clear() {
        ++revision;
        if (gallery?.ready()) await gallery.setTableUpload(key, "");
        win.localStorage.removeItem(key);
        localIcon = undefined;
        display("", null);
      },
      async apply(name) {
        if (!gallery?.ready() || !win?.URL?.createObjectURL) throw new Error("The upload gallery is unavailable.");
        const request = ++revision;
        const blob = await gallery.loadUpload(name);
        if (request !== revision) return;
        await gallery.setTableUpload(key, name);
        if (request === revision) display(name, blob);
      },
      forget(name) {
        if (name === galleryName) display("", null);
      },
      dispose() {
        ++revision;
        stop?.();
        if (galleryURL) win.URL.revokeObjectURL(galleryURL);
      },
    };
    icons.set(key, entry);
    return entry;
  };
  return {
    forTable,
    forget: (name) => { for (const entry of icons.values()) entry.forget(name); },
    dispose: () => { for (const entry of icons.values()) entry.dispose(); },
  };
}

export function createTableIconSlot(doc, win, readIcon, badge, useDefault = false) {
  const element = doc.createElement("span");
  element.setAttribute("class", "desk-db-custom-icon");
  element.setAttribute("aria-hidden", "true");
  let disposeMedia;
  const stop = effect(() => {
    disposeMedia?.();
    disposeMedia = undefined;
    const icon = readIcon();
    const fallback = () => element.replaceChildren(...(icon || useDefault ? [badge()] : []));
    if (!icon) return fallback();
    if (icon.animation) {
      const svg = doc.createElementNS("http://www.w3.org/2000/svg", "svg");
      svg.setAttribute("class", "desk-db-lottie-icon");
      try {
        disposeMedia = playIconAnimation(svg, icon.animation, doc, win, fallback);
        element.replaceChildren(svg);
      } catch {
        fallback();
      }
      return;
    }
    if (icon.data) {
      const video = doc.createElement("video");
      const url = win.URL.createObjectURL(new Blob([Uint8Array.from(icon.data, (byte) => byte.charCodeAt(0))], { type: icon.mime }));
      const reducedMotion = win.matchMedia("(prefers-reduced-motion: reduce)").matches;
      video.muted = true;
      video.setAttribute("muted", "");
      video.setAttribute("loop", "");
      video.setAttribute("playsinline", "");
      if (!reducedMotion) video.setAttribute("autoplay", "");
      const useVideoFallback = () => {
        disposeMedia();
        disposeMedia = undefined;
        fallback();
      };
      video.addEventListener("error", useVideoFallback);
      video.src = url;
      element.replaceChildren(video);
      disposeMedia = () => {
        video.removeEventListener("error", useVideoFallback);
        video.pause();
        video.removeAttribute("src");
        win.URL.revokeObjectURL(url);
      };
      return;
    }
    const image = doc.createElement("img");
    image.setAttribute("alt", "");
    image.setAttribute("aria-hidden", "true");
    image.addEventListener("error", fallback);
    image.setAttribute("src", icon.src);
    element.replaceChildren(image);
    disposeMedia = () => image.removeEventListener("error", fallback);
  });
  return { element, dispose() { stop(); disposeMedia?.(); } };
}
