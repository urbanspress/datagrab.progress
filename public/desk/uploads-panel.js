import { ForEach, bindElement, effect, renderNode, signal } from "../grex/grex.js";
import { deskIcon } from "./desk-icons.js";

const acceptedImages = ".jpg,.jpeg,.png,.gif,.svg,.ico,.webp";
const maxImageBytes = 8 * 1024 * 1024;

function sizeLabel(size) {
  if (size >= 1024 * 1024) return `${(size / (1024 * 1024)).toFixed(1)} MB`;
  if (size >= 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${size} B`;
}

export function createUploadsPanel(store, actions, category, doc, win) {
  const api = actions.apiClient;
  const queue = signal([]);
  const message = signal("");
  const url = signal("");
  const dragging = signal(false);
  const importing = signal(false);
  const dismissing = new Set();
  let sequence = 0;
  let galleryRevision = 0;
  let disposed = false;
  let importController;
  let uploadTail = Promise.resolve();

  const uploadIcon = deskIcon(doc, "uploadCloud");
  const clipIcon = deskIcon(doc, "paperclip");

  const makeItem = ({ name, size, byte_size, path, sha256 }, status) => ({
    id: ++sequence,
    name: signal(name),
    size: signal(size),
    bytes: signal(byte_size ?? String(size)),
    path: signal(path || ""),
    sha: signal(sha256 || ""),
    status: signal(status),
    percent: signal(status === "Completed" ? 100 : 0),
    preview: signal(""),
    applying: signal(false),
    reviewing: signal(false),
    removing: signal(false),
    altText: signal(""),
    decorative: signal(false),
    caption: signal(""),
    cancel: null,
  });
  const release = (entry) => {
    entry.cancel?.();
    if (entry.preview.peek()) win.URL.revokeObjectURL(entry.preview.peek());
  };
  const removeItem = (entry) => {
    queue.set(queue.peek().filter((item) => item !== entry));
    release(entry);
  };
  const hasItem = (item) => !disposed && queue.peek().includes(item);
  const preview = async (item) => {
    if (item.preview.peek() || !win?.URL?.createObjectURL || !api.loadUpload) return;
    const digest = item.sha.peek();
    try {
      const blob = await api.loadUpload(item.name.peek());
      if (hasItem(item) && item.sha.peek() === digest && !item.preview.peek()) item.preview.set(win.URL.createObjectURL(blob));
    } catch {
      // Keep the filename and controls available if the thumbnail cannot be loaded.
    }
  };

  const syncMetadata = (item, saved) => {
    const digest = saved.sha256 || "";
    if (item.sha.peek() !== digest && item.preview.peek()) {
      win.URL.revokeObjectURL(item.preview.peek());
      item.preview.set("");
    }
    item.name.set(saved.name);
    item.size.set(saved.size);
    item.bytes.set(saved.byte_size ?? String(saved.size));
    item.path.set(saved.path || "");
    item.sha.set(digest);
  };

  const refresh = async () => {
    if (!api.listUploads) return;
    const revision = galleryRevision;
    try {
      const gallery = await api.listUploads();
      if (disposed || revision !== galleryRevision) return;
      const byName = new Map(gallery.map((file) => [file.name, file]));
      for (const item of queue.peek()) {
        if (item.status.peek() !== "Completed") continue;
        const saved = byName.get(item.name.peek());
        if (saved) {
          syncMetadata(item, saved);
          byName.delete(saved.name);
        } else removeItem(item);
      }
      const fresh = [...byName.values()]
        .filter(({ name }) => !dismissing.has(name)).map((file) => makeItem(file, "Completed"));
      queue.set([...queue.peek(), ...fresh]);
      for (const item of queue.peek()) if (item.status.peek() === "Completed") void preview(item);
    } catch (error) {
      if (!disposed) message.set(error.message);
    }
  };
  const stopRefresh = effect(() => {
    if (store.settingsActive.get() && category.get() === "Uploads" && store.sessionReady.get()) void refresh();
  });
  const complete = (item, saved) => {
    ++galleryRevision;
    syncMetadata(item, saved);
    item.percent.set(100);
    item.status.set("Completed");
    void preview(item);
  };
  const addFiles = (files) => {
    if (!api.uploadImage || !store.sessionReady.peek()) return;
    const added = Array.from(files || []).slice(0, 64).map((file) => {
      const item = makeItem(file, "Queued");
      uploadTail = uploadTail.then(async () => {
        if (!hasItem(item)) return;
        try {
          if (file.size < 1 || file.size > maxImageBytes) throw new Error("Choose an image up to 8 MB.");
          item.status.set("Uploading...");
          const saved = await api.uploadImage(file, item.percent.set, (cancel) => { item.cancel = cancel; });
          if (hasItem(item)) complete(item, saved);
          else if (!disposed) await refresh();
        } catch (error) {
          if (hasItem(item)) item.status.set(error.message);
        } finally {
          item.cancel = null;
        }
      });
      return item;
    });
    queue.set([...added, ...queue.peek()]);
  };
  const importURL = async (event) => {
    event.preventDefault();
    const value = url.peek().trim();
    if (!value || importing.peek()) return;
    importing.set(true);
    message.set("Importing image...");
    importController = new AbortController();
    try {
      const image = await api.importUpload(value, importController.signal);
      if (disposed) return;
      ++galleryRevision;
      const item = makeItem(image, "Completed");
      queue.set([item, ...queue.peek()]);
      void preview(item);
      url.set("");
      message.set(`Imported ${image.name}.`);
    } catch (error) {
      if (!disposed) message.set(error.message);
    } finally {
      importController = null;
      importing.set(false);
    }
  };
  const remove = async (item) => {
    if (item.status.peek() !== "Completed") {
      removeItem(item);
      return;
    }
    const name = item.name.peek();
    item.removing.set(true);
    dismissing.add(name);
    try {
      await api.deleteUpload(name);
      ++galleryRevision;
      actions.forgetUpload?.(name);
      removeItem(item);
      message.set(`Removed ${name}.`);
    } catch (error) {
      message.set(error.message);
    } finally {
      dismissing.delete(name);
      item.removing.set(false);
    }
  };
  const apply = async (item) => {
    const name = item.name.peek();
    item.applying.set(true);
    try {
      await actions.applyUpload(name);
      message.set(`Applied ${name} to the active table.`);
    } catch (error) {
      message.set(error.message);
    } finally {
      item.applying.set(false);
    }
  };
  const copyPath = async (item) => {
    try {
      if (!win?.navigator?.clipboard) throw new Error("System clipboard is unavailable.");
      await win.navigator.clipboard.writeText(item.path.peek());
      message.set(`Copied the path for ${item.name.peek()}.`);
    } catch (error) {
      message.set(error.message);
    }
  };
  const review = async (item) => {
    item.reviewing.set(true);
    message.set("Preparing the database write for review…");
    try {
      await actions.reviewMedia({
        name: item.name.peek(), sha256: item.sha.peek(), alt_text: item.altText.peek(),
        is_decorative: item.decorative.peek(), caption: item.caption.peek(),
      });
      message.set("");
    } catch (error) {
      message.set(error.message);
    } finally {
      item.reviewing.set(false);
    }
  };
  const field = (label, value, attrs = {}) => ({
    tag: "label", children: [
      { tag: "span", text: label },
      { tag: "input", attrs: { type: "text", value, ...attrs }, on: { input: ({ target }) => value.set(target.value) } },
    ],
  });

  const items = ForEach({
    items: queue,
    key: (item) => item.id,
    parent: { tag: "ul", attrs: { class: "desk-upload-queue", "aria-label": "Upload queue and saved images" } },
    render: (entry) => {
      const item = entry.peek();
      const complete = () => item.status.get() === "Completed";
      const localOnly = () => /\.svg$/i.test(item.name.get());
      const itemBusy = () => item.reviewing.get() || item.applying.get() || item.removing.get();
      const thumbnail = doc.createElement("img");
      thumbnail.setAttribute("alt", "");
      thumbnail.setAttribute("aria-hidden", "true");
      thumbnail.setAttribute("width", "36");
      thumbnail.setAttribute("height", "36");
      const stopThumbnail = effect(() => {
        const preview = item.preview.get();
        if (preview) {
          thumbnail.setAttribute("src", preview);
          thumbnail.removeAttribute("hidden");
        } else {
          thumbnail.removeAttribute("src");
          thumbnail.setAttribute("hidden", "");
        }
      });
      const progress = doc.createElement("progress");
      const progressBinding = bindElement(progress, { attrs: { class: "desk-upload-progress", max: "100",
        value: () => String(item.percent.get()), "aria-label": () => `${item.name.get()} upload progress` } });
      const row = renderNode({
        tag: "li", attrs: { class: "desk-upload-item" }, children: [
          { tag: "section", attrs: { class: "desk-upload-file" }, children: [
            { tag: "span", attrs: { class: "desk-upload-thumb", "aria-hidden": "true" }, children: [
              thumbnail,
            ] },
            { tag: "span", attrs: { class: "desk-upload-filename", "data-tooltip": item.name }, text: item.name },
            { tag: "span", attrs: { class: "desk-upload-size", "data-tooltip": () => `${item.bytes.get()} bytes` },
              text: () => complete() ? `${item.bytes.get()} B` : sizeLabel(item.size.get()) },
            { tag: "button", attrs: { type: "button", class: "grex-button desk-upload-remove",
              "aria-label": () => `${complete() ? "Delete" : "Remove"} ${item.name.get()}`, disabled: itemBusy },
            text: () => complete() ? "Delete" : "Remove", on: { click: () => remove(item) } },
          ] },
          progress,
          { tag: "p", attrs: { class: "desk-upload-hash", hidden: () => !complete() || !item.sha.get() },
            text: () => `SHA-256 ${item.sha.get()}` },
          { tag: "details", attrs: { class: "desk-media-fields", hidden: () => !complete() || localOnly() }, children: [
            { tag: "summary", text: "Image description" },
            field("Alt text", item.altText, { maxlength: "512", disabled: item.decorative }),
            { tag: "label", children: [
              { tag: "input", attrs: { type: "checkbox", checked: item.decorative }, on: { change: ({ target }) => {
                if (target.checked) item.altText.set("");
                item.decorative.set(target.checked);
              } } },
              { tag: "span", text: "Decorative" },
            ] },
            field("Caption", item.caption, { maxlength: "4096" }),
          ] },
          { tag: "section", attrs: { class: "desk-upload-item-footer" }, children: [
            { tag: "span", attrs: { class: "desk-upload-status", "data-completed": () => item.status.get() === "Completed" ? "" : null },
              text: () => item.status.get() === "Uploading..." && item.percent.get() > 0
                ? `${item.percent.get()}% done` : item.status.get() },
            { tag: "button", attrs: { type: "button", class: "grex-button desk-upload-apply",
              hidden: () => !complete(), disabled: () => !actions.canApplyUpload() || itemBusy() },
            text: "Apply to Active Table", on: { click: () => apply(item) } },
            { tag: "button", attrs: { type: "button", class: "grex-button desk-upload-copy", hidden: () => !complete(),
              disabled: () => !item.path.get(), "aria-label": () => `Copy path for ${item.name.get()}` },
            text: "Copy Path", on: { click: () => copyPath(item) } },
            { tag: "button", attrs: { type: "button", class: "grex-button desk-upload-save", hidden: () => !complete(),
              disabled: () => !actions.mediaTarget?.() || localOnly() || !item.sha.get() || itemBusy(),
              "data-tooltip": () => localOnly() ? "SVG images stay in the local Media Library" : "Review the database write",
              "aria-label": () => `Save ${item.name.get()} to DB` },
            text: "Save to DB", on: { click: () => review(item) } },
          ] },
        ],
      }, { document: doc });
      return { element: row.element, dispose() {
        row.dispose();
        progressBinding.dispose();
        stopThumbnail();
      } };
    },
  }, { document: doc });

  const node = {
    tag: "section", attrs: { class: "desk-settings-card desk-uploads", "aria-labelledby": "desk-uploads-title" }, children: [
      { tag: "h3", attrs: { id: "desk-uploads-title" }, text: "Media Library" },
      { tag: "section", attrs: { class: "desk-uploads-columns" }, children: [
        { tag: "section", attrs: { class: "desk-upload-dropzone", "data-dragging": () => String(dragging.get()) },
          on: {
            dragover: (event) => {
              event.preventDefault();
              dragging.set(true);
            },
            dragleave: (event) => {
              if (!event.currentTarget.contains(event.relatedTarget)) dragging.set(false);
            },
            drop: (event) => {
              event.preventDefault();
              dragging.set(false);
              addFiles(event.dataTransfer?.files);
            },
          }, children: [
            uploadIcon,
            { tag: "p", text: "Drag files to upload" },
            { tag: "input", attrs: { id: "desk-upload-files", type: "file", accept: acceptedImages, multiple: true, hidden: true,
              "aria-label": "Image files to upload" },
              on: { change: ({ target }) => { addFiles(target.files); target.value = ""; } } },
            { tag: "button", attrs: { type: "button", class: "grex-button desk-upload-action", disabled: () => !store.sessionReady.get() },
              text: "Choose Files", on: { click: () => doc.querySelector("#desk-upload-files").click() } },
          ] },
        { tag: "section", attrs: { class: "desk-upload-list" }, children: [
          { tag: "h4", text: "Images" },
          { tag: "p", attrs: { class: "desk-upload-empty", hidden: () => queue.get().length > 0 }, text: "No images uploaded yet." },
          items.element,
        ] },
      ] },

      { tag: "form", attrs: { class: "desk-upload-url", "aria-labelledby": "desk-upload-url-heading" }, on: { submit: importURL },
        children: [
          { tag: "h4", attrs: { id: "desk-upload-url-heading" }, text: "Import from URL" },
          { tag: "section", attrs: { class: "desk-upload-url-pill" }, children: [
            clipIcon,
            { tag: "input", attrs: { type: "url", value: url, required: true, placeholder: "paste link here...",
              "aria-label": "Image URL", disabled: importing }, on: { input: ({ target }) => url.set(target.value) } },
            { tag: "button", attrs: { type: "submit", class: "grex-button desk-upload-action",
              disabled: () => !store.sessionReady.get() || importing.get() || !url.get().trim() }, text: "Import" },
          ] },
        ] },
      { tag: "p", attrs: { role: "status", class: "desk-upload-message" }, text: message },
    ],
  };
  return { node, dispose() {
    disposed = true;
    stopRefresh();
    importController?.abort();
    for (const entry of queue.peek()) release(entry);
    items.dispose();
  } };
}
