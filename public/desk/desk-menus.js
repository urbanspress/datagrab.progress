import { signal } from "../grex/grex.js";

export function createDeskMenus(doc, win, entries) {
  const open = signal(null);
  const hovered = signal(null);
  const selectedAction = signal(null);
  let hoverOpened = false;
  let context = null;
  const triggerId = (name) => entries[name].id || `desk-menu-${name.toLowerCase()}`;
  const trigger = (name) => doc.querySelector(`#${triggerId(name)}`);
  const popup = (name) => doc.querySelector(`#${triggerId(name)}-popup`);
  const commands = (name) => Array.isArray(entries[name]) ? entries[name] : entries[name].commands;
  const items = (name) => Array.from(popup(name).querySelectorAll('[role="menuitem"], [role="menuitemradio"], [role="menuitemcheckbox"]'));
  const isCommand = (item) => item.getAttribute("role") !== "menuitemcheckbox";

  function moveTo(name) {
    if (hovered.peek() !== name) hovered.set(null);
    if (selectedAction.peek() !== name) selectedAction.set(null);
    if (open.peek() !== name) close();
  }

  function show(name, last = false, focus = true) {
    moveTo(name);
    hoverOpened = !focus;
    open.set(name);
    const menu = popup(name);
    const anchor = trigger(name);
    if (anchor.getBoundingClientRect && menu.offsetParent) {
      const zoom = anchor.currentCSSZoom || 1;
      const bounds = menu.offsetParent.getBoundingClientRect();
      const right = Math.min(bounds.right, win.innerWidth);
      const left = Math.max(bounds.left, Math.min(anchor.getBoundingClientRect().left, right - (menu.offsetWidth + 4) * zoom));
      menu.style.setProperty("--desk-menu-left", `${(left - bounds.left) / zoom}px`);
    }
    if (focus) {
      const commands = items(name).filter(isCommand);
      (last ? commands.at(-1) : commands[0])?.focus();
    }
  }

  function close(restore = false) {
    const name = open.peek();
    if (!name) return;
    open.set(null);
    hoverOpened = false;
    entries[name].onClose?.();
    if (restore) trigger(name).focus();
  }

  function enterTrigger(event, name) {
    if (event.pointerType === "touch" || hovered.peek() === name) return;
    const focused = doc.activeElement;
    if (focused !== trigger(name) && (focused?.closest(".desk-menuitem") ||
        (open.peek() !== name && focused?.closest(".desk-header-menu-popup")))) {
      focused.blur();
    }
    hovered.set(name);
    moveTo(name);
    if (open.peek() !== name && commands(name)) show(name, false, false);
  }

  function leaveTrigger(event, name) {
    if (event.pointerType === "touch") return;
    if (hovered.peek() === name) hovered.set(null);
    leaveMenu(event, name);
  }

  function leaveMenu(event, name) {
    if (!entries[name].closeOnLeave || open.peek() !== name || event.pointerType === "touch") return;
    const destination = event.relatedTarget?.closest?.(`#${triggerId(name)}, #${triggerId(name)}-popup`);
    if (!destination) close(Boolean(doc.activeElement?.closest(".desk-header-menu-popup")));
  }

  function leaveHeader(event) {
    if (event.pointerType === "touch" || event.relatedTarget?.closest?.("#desk-header")) return;
    hovered.set(null);
    close(Boolean(doc.activeElement?.closest(".desk-header-menu-popup")));
  }

  function invoke(entry, target) {
    if (entry.disabled?.()) return;
    close(true);
    return entry.run(target);
  }

  const names = Object.keys(entries);
  function horizontal(event, name, showMenu) {
    const direction = event.key === "ArrowLeft" ? -1 : 1;
    const next = names[(names.indexOf(name) + direction + names.length) % names.length];
    event.preventDefault();
    if (showMenu && commands(next)) {
      show(next);
    } else {
      moveTo(next);
      trigger(next).focus();
    }
  }

  const menubar = {
    tag: "nav",
    attrs: { class: "desk-menubar", "aria-label": "Application menus" },
    children: names.map((name) => {
      const id = triggerId(name);
      const entry = entries[name];
      const hasPopup = Boolean(commands(name));
      const attrs = { id, type: "button", class: "desk-menuitem", ...entry.attrs,
        "data-hovered": () => hovered.get() === name ? "true" : null };
      if (hasPopup) {
        attrs["aria-haspopup"] = "menu";
        attrs["aria-controls"] = `${id}-popup`;
        attrs["aria-expanded"] = () => String(open.get() === name);
      }
      if (entry.pressed) {
        attrs["aria-pressed"] = () => String(selectedAction.get() === name && entry.pressed());
      }
      return {
        tag: "button",
        attrs,
        ...(entry.children ? { children: entry.children } : { text: name }),
        on: {
          pointerenter: (event) => enterTrigger(event, name),
          mouseenter: (event) => enterTrigger(event, name),
          pointerleave: (event) => leaveTrigger(event, name),
          mouseleave: (event) => leaveTrigger(event, name),
          click: () => {
            if (entry.run) {
              moveTo(name);
              close();
              return entry.run();
            }
            if (open.peek() === name && !hoverOpened) close(true);
            else show(name);
          },
          keydown: (event) => {
            if (["ArrowLeft", "ArrowRight"].includes(event.key)) horizontal(event, name, Boolean(open.peek()));
            if (hasPopup && ["ArrowDown", "ArrowUp"].includes(event.key)) {
              event.preventDefault();
              show(name, event.key === "ArrowUp");
            }
          },
        },
      };
    }),
  };
  const popups = names.filter((name) => commands(name)).map((name) => {
    const id = triggerId(name);
    return {
      tag: "section",
      attrs: { id: `${id}-popup`, class: "desk-menu-popup desk-header-menu-popup", role: "menu", "aria-labelledby": id,
        hidden: () => open.get() !== name },
      on: {
        pointerleave: (event) => leaveMenu(event, name),
        mouseleave: (event) => leaveMenu(event, name),
        keydown: (event) => {
          const key = event.key;
          if (key === "Tab") {
            close(true);
          } else if (key === "ArrowLeft" || key === "ArrowRight") {
            horizontal(event, name, true);
          } else if (["ArrowDown", "ArrowUp", "Home", "End"].includes(key)) {
            event.preventDefault();
            const entries = items(name);
            const index = entries.indexOf(doc.activeElement);
            if (key === "Home") entries.find(isCommand)?.focus();
            else if (key === "End") entries.findLast(isCommand)?.focus();
            else entries[(index + (key === "ArrowDown" ? 1 : -1) + entries.length) % entries.length]?.focus();
          }
        },
      },
      children: commands(name).map((entry) => {
        const command = {
          tag: "button",
          attrs: { ...entry.attrs, id: entry.id, class: "desk-menu-command", type: "button",
            role: entry.checked ? "menuitemradio" : "menuitem", tabindex: "-1",
            "aria-checked": entry.checked && (() => String(entry.checked())),
            "aria-keyshortcuts": entry.shortcut?.replace(/^Ctrl\+/, "Control+"),
            "aria-disabled": () => entry.disabled?.() ? "true" : null },
          on: {
            click: () => invoke(entry, context),
            ...(entry.preview && {
              pointerenter: (event) => {
                if (event.pointerType !== "touch" && open.peek() === name) entry.preview();
              },
              mouseenter: () => { if (open.peek() === name) entry.preview(); },
              focus: () => { if (open.peek() === name) entry.preview(); },
            }),
          },
          children: [entry.icon ? { tag: "span", attrs: { class: "desk-menu-command-label" },
            children: [entry.icon, { tag: "span", text: entry.label }] } : { tag: "span", text: entry.label },
            ...(entry.checked ? [{ tag: "span", attrs: { "aria-hidden": "true" }, text: () => entry.checked() ? "✓" : "" }] : []),
            ...(entry.shortcut ? [{ tag: "code", attrs: { class: "desk-menu-shortcut", "aria-hidden": "true" }, text: entry.shortcut }] : [])],
        };
        return entry.favorite ? { tag: "section", attrs: { role: "presentation", class: "desk-theme-menu-row" },
          children: [command, entry.favorite] } : command;
      }),
    };
  });

  function onPointerDown(event) {
    if (!event.target.closest?.(".desk-menubar, .desk-menu-popup")) close();
  }
  function onFocus(event) {
    const name = names.find((name) => triggerId(name) === event.target.id);
    if (name) {
      moveTo(name);
    } else if (!event.target.closest?.(".desk-menu-popup")) {
      context = event.target;
      close();
    }
  }
  function onEscape(event) {
    if (open.peek() && event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation?.();
      close(!hoverOpened || Boolean(doc.activeElement?.closest(".desk-header-menu-popup")));
    }
  }
  function listen() {
    doc.addEventListener("pointerdown", onPointerDown);
    doc.addEventListener("focusin", onFocus);
    doc.addEventListener("keydown", onEscape, true);
    win?.addEventListener?.("blur", closeOnBlur);
    return () => {
      close();
      doc.removeEventListener("pointerdown", onPointerDown);
      doc.removeEventListener("focusin", onFocus);
      doc.removeEventListener("keydown", onEscape, true);
      win?.removeEventListener?.("blur", closeOnBlur);
    };
  }

  function closeOnBlur() {
    if (entries[open.peek()]?.closeOnLeave) close();
  }

  function selectAction(name) {
    moveTo(name);
    selectedAction.set(name);
  }

  return { menubar, popups, listen, invoke, show, selectAction,
    headerEvents: { pointerleave: leaveHeader, mouseleave: leaveHeader } };
}
