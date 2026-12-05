import { signal } from "../grex/grex.js";

const steps = [
  { targets: ["#desk-activity-rail"], side: "right", title: "Activity Rail",
    text: "Open Settings, Uploads, or Database Connections from the left rail." },
  { targets: ["#desk-rail-collapse-btn", "#desk-db-columns-pane"], side: "right", database: true, title: "Columns and Tables",
    text: "Show or hide the columns sidebar. Use Add Table to open another table beside the current one." },
  { targets: [".desk-db-subtabs"], database: true, title: "Database Toolbar",
    text: "Inspect Structure, run SQL, view a Diagram, or Export. Use New Row, Undo, Undock, Redo, Refresh, and Share from the same toolbar." },
  { targets: ["#db-subpanel-data :is(.desk-db-grid, .desk-db-empty-grid)"], database: true, title: "Data Grid",
    text: "Open a table to browse rows. Type in a column filter or use its sort arrows to reorder the rows." },
  { targets: ["#desk-status-bar"], database: true, title: "Status Bar",
    text: "Check the active connection and database. Click either status button to open Database Connections." },
  { targets: [".desk-window-controls"], title: "Window Controls",
    text: "Adjust zoom, minimize, toggle fullscreen with the button or F11, or close the window." },
];

function clamp(value, min, max) {
  return Math.max(min, Math.min(value, max));
}

export function createOnboardingTour(doc, win, revealDatabase, onFinish) {
  const step = signal(-1);
  let root;
  let card;
  let highlight;
  let advance;
  let observer;
  let restoreStudio;
  let opener;
  let targets = [];

  function position() {
    if (step.peek() < 0 || !card?.getBoundingClientRect) return;
    const zoom = card.currentCSSZoom || 1;
    const margin = 16 * zoom;
    const gap = 12 * zoom;
    const { width, height } = card.getBoundingClientRect();
    const rects = targets.map((target) => target.getBoundingClientRect()).filter(({ width, height }) => width && height);
    highlight.hidden = !rects.length;
    const maxLeft = win.innerWidth - width - margin;
    const maxTop = win.innerHeight - height - margin;
    let left = margin;
    let top = margin;
    let arrow = 0;
    let side = "none";
    if (rects.length) {
      const bounds = {
        left: Math.min(...rects.map((rect) => rect.left)), right: Math.max(...rects.map((rect) => rect.right)),
        top: Math.min(...rects.map((rect) => rect.top)), bottom: Math.max(...rects.map((rect) => rect.bottom)),
      };
      const centerX = (bounds.left + bounds.right) / 2;
      const centerY = (bounds.top + bounds.bottom) / 2;
      const outlineLeft = Math.max(0, bounds.left - 3);
      const outlineTop = Math.max(0, bounds.top - 3);
      highlight.style.setProperty("--desk-tour-highlight-left", `${outlineLeft / zoom}px`);
      highlight.style.setProperty("--desk-tour-highlight-top", `${outlineTop / zoom}px`);
      highlight.style.setProperty("--desk-tour-highlight-width", `${(Math.min(win.innerWidth, bounds.right + 3) - outlineLeft) / zoom}px`);
      highlight.style.setProperty("--desk-tour-highlight-height", `${(Math.min(win.innerHeight, bounds.bottom + 3) - outlineTop) / zoom}px`);
      if (steps[step.peek()].side === "right" && bounds.right + gap <= maxLeft) {
        side = "left";
        left = bounds.right + gap;
        top = clamp(centerY - height / 2, margin, maxTop);
        arrow = clamp(centerY - top, margin, height - margin);
      } else {
        side = bounds.bottom + gap <= maxTop || bounds.top - margin < win.innerHeight - bounds.bottom ? "top" : "bottom";
        top = clamp(side === "top" ? bounds.bottom + gap : bounds.top - height - gap, margin, maxTop);
        left = clamp(centerX - width / 2, margin, maxLeft);
        arrow = clamp(centerX - left, margin, width - margin);
      }
    }
    card.style.setProperty("--desk-tour-left", `${left / zoom}px`);
    card.style.setProperty("--desk-tour-top", `${top / zoom}px`);
    card.style.setProperty("--desk-tour-arrow", `${arrow / zoom}px`);
    card.setAttribute("data-arrow", side);
  }

  function show(index) {
    const current = steps[index];
    if (current.database && !restoreStudio) restoreStudio = revealDatabase();
    targets = current.targets.map((selector) => root.querySelector(selector)).filter(Boolean);
    step.set(index);
    observer?.disconnect();
    for (const element of [card, ...targets]) observer?.observe(element);
    position();
    advance.focus({ preventScroll: true });
  }

  function start() {
    if (step.peek() < 0) opener = doc.activeElement;
    show(0);
  }

  function finish() {
    step.set(-1);
    highlight.hidden = true;
    observer?.disconnect();
    restoreStudio?.();
    restoreStudio = null;
    const fallback = root.querySelector("#desk-rail-user-btn");
    const focusTarget = opener && opener !== doc.body && opener.isConnected !== false ? opener : fallback;
    focusTarget?.focus({ preventScroll: true });
    opener = null;
    onFinish?.();
  }

  const node = {
    tag: "aside",
    attrs: { id: "desk-onboarding-tour", role: "dialog", "aria-label": "DataGrab Guided Tour",
      "aria-describedby": "desk-tour-description", hidden: () => step.get() < 0 },
    on: { keydown: (event) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      finish();
    } },
    children: [
      { tag: "button", attrs: { id: "desk-tour-dismiss", type: "button", "aria-label": "Dismiss walkthrough" },
        on: { click: finish }, text: "×" },
      { tag: "section", attrs: { id: "desk-tour-description", "aria-live": "polite", "aria-atomic": "true" }, children: [
        { tag: "strong", text: () => steps[step.get()]?.title || "" },
        { tag: "p", text: () => steps[step.get()]?.text || "" },
      ] },
      { tag: "footer", children: [
        { tag: "span", attrs: { id: "desk-tour-counter" }, text: () => `${step.get() + 1} of ${steps.length}` },
        { tag: "button", attrs: { id: "desk-tour-next", type: "button" },
          on: { click: () => step.peek() + 1 === steps.length ? finish() : show(step.peek() + 1) }, text: "Got it" },
      ] },
    ],
  };

  const spotlight = { tag: "section", attrs: { id: "desk-tour-spotlight", "aria-hidden": "true", hidden: true } };

  function mount(element) {
    root = element;
    card = root.querySelector("#desk-onboarding-tour");
    highlight = root.querySelector("#desk-tour-spotlight");
    advance = card.querySelector("#desk-tour-next");
    if (win?.ResizeObserver) observer = new win.ResizeObserver(position);
    win?.addEventListener?.("resize", position);
    doc.addEventListener("scroll", position, true);
  }

  function dispose() {
    observer?.disconnect();
    win?.removeEventListener?.("resize", position);
    doc.removeEventListener("scroll", position, true);
  }

  return { node, spotlight, mount, start, position, dispose };
}
