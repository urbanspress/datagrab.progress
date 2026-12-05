export function enableTabReordering(strip, doc, win, moveTab) {
  let drag;
  let frame;
  let suppressClick = false;
  const settling = new Map();
  const documents = () => Array.from(strip.children).filter((tab) => tab.closest(".desk-db-document") === tab);

  function stopSettling() {
    for (const animation of settling.values()) animation.cancel();
    settling.clear();
  }

  function finish() {
    if (frame !== undefined) win.cancelAnimationFrame(frame);
    frame = undefined;
    const previous = drag;
    drag = undefined;
    if (!previous?.tabs) return previous;
    strip.removeAttribute("data-reordering");
    previous.tab.removeAttribute("data-dragging");
    for (const { tab } of previous.tabs) tab.style.transform = "";
    if (strip.hasPointerCapture(previous.id)) strip.releasePointerCapture(previous.id);
    return previous;
  }

  function pointerdown(event) {
    suppressClick = false;
    if (drag || event.isPrimary === false || event.button !== 0 || event.target.closest(".desk-db-document-close")) return;
    const tab = event.target.closest(".desk-db-document");
    if (tab?.parentNode !== strip || documents().length < 2) return;
    stopSettling();
    drag = { id: event.pointerId, tab, start: event.clientX, x: event.clientX };
  }

  function positionTabs() {
    const { tabs, from, startOffset, zoom, x } = drag;
    const stripLeft = strip.getBoundingClientRect().left;
    const deltaX = (x - stripLeft) / zoom - startOffset;
    const bounds = tabs.map(({ tab }) => {
      const rect = tab.getBoundingClientRect();
      // Remove the current animation offset to measure the live layout slot.
      const transform = win.getComputedStyle(tab).transform;
      const shift = transform === "none" ? 0 : new win.DOMMatrixReadOnly(transform).m41 * zoom;
      return { left: rect.left - shift, right: rect.right - shift, middle: (rect.left + rect.right) / 2 - shift };
    });
    const source = bounds[from];
    const draggedCenter = source.middle + deltaX * zoom;
    let to = from;
    for (const [index, { middle }] of bounds.entries()) {
      if (index < from && draggedCenter <= middle) {
        to = Math.min(to, index);
      } else if (index > from && draggedCenter >= middle) {
        to = index;
      }
    }
    drag.tab.style.transform = `translateX(${deltaX}px)`;
    const gap = from < bounds.length - 1 ? bounds[from + 1].left - source.right : source.left - bounds[from - 1].right;
    const slotWidth = (source.right - source.left + gap) / zoom;
    drag.to = to;
    for (const [index, { tab }] of tabs.entries()) {
      if (index === from) continue;
      const shift = index >= to && index < from ? slotWidth : index <= to && index > from ? -slotWidth : 0;
      const transform = shift ? `translateX(${shift}px)` : "";
      if (tab.style.transform !== transform) tab.style.transform = transform;
    }
  }

  function scrollAtEdge() {
    const viewport = strip.closest(".desk-db-tab-viewport");
    if (!viewport || viewport.scrollWidth <= viewport.clientWidth) return;
    const { left, right } = viewport.getBoundingClientRect();
    const edge = Math.min(30, (right - left) / 4);
    const distance = drag.x < left + edge ? drag.x - left - edge : Math.max(0, drag.x - right + edge);
    const speed = Math.max(-14, Math.min(distance / 3, 14));
    if (!speed) return;
    const previous = viewport.scrollLeft;
    viewport.scrollLeft += speed;
    if (viewport.scrollLeft === previous) return;
    positionTabs();
  }

  function animateDrag() {
    scrollAtEdge();
    frame = win.requestAnimationFrame(animateDrag);
  }

  function pointermove(event) {
    if (drag?.id !== event.pointerId) return;
    drag.x = event.clientX;
    if (!drag.tabs) {
      if (Math.abs(drag.x - drag.start) < 4) return;
      const left = strip.getBoundingClientRect().left;
      const zoom = strip.currentCSSZoom || 1;
      const tabs = documents().map((tab) => ({ tab }));
      const from = tabs.findIndex(({ tab }) => tab === drag.tab);
      if (from < 0) return finish();
      strip.setPointerCapture(event.pointerId);
      Object.assign(drag, { tabs, from, zoom, startOffset: (drag.start - left) / zoom });
      strip.setAttribute("data-reordering", "");
      drag.tab.setAttribute("data-dragging", "");
      suppressClick = true;
    }
    positionTabs();
    if (frame === undefined && win?.requestAnimationFrame) frame = win.requestAnimationFrame(animateDrag);
  }

  function pointerup(event) {
    if (drag?.id !== event.pointerId) return;
    if (!drag.tabs) {
      finish();
      return;
    }
    drag.x = event.clientX;
    positionTabs();
    const fromRects = win?.matchMedia?.("(prefers-reduced-motion: no-preference)")?.matches
      ? drag.tabs.map(({ tab }) => [tab, tab.getBoundingClientRect().left]) : [];
    const zoom = drag.zoom;
    const { from, to } = finish();
    if (from !== to) moveTab(from, to);
    for (const [tab, left] of fromRects) {
      const offset = (left - tab.getBoundingClientRect().left) / zoom;
      if (!tab.animate || Math.abs(offset) < .5) continue;
      const animation = tab.animate([{ transform: `translateX(${offset}px)` }, { transform: "none" }],
        { duration: 160, easing: "cubic-bezier(.2, 0, 0, 1)" });
      settling.set(tab, animation);
      const clear = () => { if (settling.get(tab) === animation) settling.delete(tab); };
      animation.finished.then(clear, clear);
    }
  }

  function cancel(event) {
    if (drag?.id === event.pointerId) finish();
  }

  function click(event) {
    if (!suppressClick || event.detail === 0) return;
    suppressClick = false;
    event.preventDefault();
    event.stopPropagation();
  }

  function keydown(event) {
    if (event.key === "Escape" && drag?.tabs) {
      event.preventDefault();
      finish();
      return;
    }
    if (!event.altKey || !event.shiftKey || !["ArrowLeft", "ArrowRight"].includes(event.key)) return;
    const tabs = documents();
    const from = tabs.indexOf(event.target.closest(".desk-db-document"));
    const to = from + (event.key === "ArrowLeft" ? -1 : 1);
    if (from < 0 || to < 0 || to >= tabs.length) return;
    event.preventDefault();
    moveTab(from, to);
    event.target.focus();
  }

  strip.addEventListener("pointerdown", pointerdown);
  strip.addEventListener("lostpointercapture", cancel);
  strip.addEventListener("click", click, true);
  strip.addEventListener("keydown", keydown);
  doc.addEventListener("pointermove", pointermove, true);
  doc.addEventListener("pointerup", pointerup, true);
  doc.addEventListener("pointercancel", cancel, true);
  return {
    cancel: finish,
    dispose() {
      finish();
      stopSettling();
      strip.removeEventListener("pointerdown", pointerdown);
      strip.removeEventListener("lostpointercapture", cancel);
      strip.removeEventListener("click", click, true);
      strip.removeEventListener("keydown", keydown);
      doc.removeEventListener("pointermove", pointermove, true);
      doc.removeEventListener("pointerup", pointerup, true);
      doc.removeEventListener("pointercancel", cancel, true);
    },
  };
}
