export function mountDeskTooltips(root, doc, win) {
  const tooltip = doc.createElement("span");
  tooltip.className = "desk-tooltip";
  tooltip.setAttribute("role", "tooltip");
  tooltip.hidden = true;

  let anchor;
  let hideTimer;
  function hide() {
    clearTimeout(hideTimer);
    anchor = null;
    tooltip.hidden = true;
  }

  function show(event) {
    if (event.pointerType === "touch") return;
    if (event.target === tooltip) {
      clearTimeout(hideTimer);
      return;
    }
    const target = event.target.closest?.("[data-tooltip]");
    if (!target) return;
    clearTimeout(hideTimer);
    if (target === anchor) return;
    anchor = target;
    (target.closest("dialog[open]") || doc.body).appendChild(tooltip);
    tooltip.textContent = target.getAttribute("data-tooltip");
    tooltip.hidden = false;
    const zoom = tooltip.currentCSSZoom || 1;
    const edge = 4;
    tooltip.style.maxWidth = `${(doc.documentElement.clientWidth - edge * 2) / zoom}px`;
    const rect = target.getBoundingClientRect();
    const { width, height } = tooltip.getBoundingClientRect();
    const left = Math.max(edge, Math.min(rect.left + (rect.width - width) / 2,
      doc.documentElement.clientWidth - width - edge));
    const above = rect.top - height - 6;
    // The title bar can sit against the top edge with no room above its controls.
    const top = above >= edge ? above : Math.min(rect.bottom + 6, doc.documentElement.clientHeight - height - edge);
    tooltip.style.left = `${left / zoom}px`;
    tooltip.style.top = `${Math.max(edge, top) / zoom}px`;
  }

  function leave(event) {
    if (!anchor || anchor.contains(event.relatedTarget) || tooltip.contains(event.relatedTarget)) return;
    // Keep the tooltip open while the pointer crosses the gap above its control.
    clearTimeout(hideTimer);
    hideTimer = setTimeout(hide, 160);
  }

  const onKey = (event) => { if (event.key === "Escape") hide(); };
  const listeners = { pointerover: show, pointerout: leave, focusin: show, focusout: hide, click: hide, keydown: onKey };
  for (const [name, listener] of Object.entries(listeners)) root.addEventListener(name, listener);
  tooltip.addEventListener("pointerover", show);
  tooltip.addEventListener("pointerout", leave);
  root.addEventListener("scroll", hide, true);
  win?.addEventListener?.("resize", hide);
  win?.addEventListener?.("blur", hide);
  return () => {
    hide();
    for (const [name, listener] of Object.entries(listeners)) root.removeEventListener(name, listener);
    root.removeEventListener("scroll", hide, true);
    win?.removeEventListener?.("resize", hide);
    win?.removeEventListener?.("blur", hide);
    tooltip.parentNode?.removeChild(tooltip);
  };
}
