import { Icon } from "../grex/grex.js";

const SVG_NS = "http://www.w3.org/2000/svg";

const sortUpPath = {
  tag: "path",
  attrs: {
    d: "M32.03374,10.50618L48.76830,27.24074L46.66765,29.34139L32.02491,14.69865L17.32040,29.40316L15.22858,27.31134L32.03374,10.50618Z",
    fill: "currentColor",
  },
};

const sortDownPath = {
  tag: "path",
  attrs: {
    d: "M31.96626,53.49382L15.23170,36.75926L17.33235,34.65861L31.97509,49.30135L46.67960,34.59684L48.77142,36.68866L31.96626,53.49382Z",
    fill: "currentColor",
  },
};

const iconSpecs = {
  // Subtabs & Toolbar Icons
  structureBrick: {
    defaultClass: "desk-inline-icon desk-icon-structure-brick",
    paths: [
      { tag: "rect", attrs: { x: "2", y: "3", width: "12", height: "4.8", fill: "currentColor" } },
      { tag: "rect", attrs: { x: "16", y: "3", width: "6", height: "4.8", fill: "currentColor" } },
      { tag: "rect", attrs: { x: "2", y: "9.6", width: "6", height: "4.8", fill: "currentColor" } },
      { tag: "rect", attrs: { x: "10", y: "9.6", width: "12", height: "4.8", fill: "currentColor" } },
      { tag: "rect", attrs: { x: "2", y: "16.2", width: "20", height: "4.8", fill: "currentColor" } },
    ],
    post: (svg) => {
      for (const rect of svg.querySelectorAll("rect")) rect.setAttribute("rx", "0.8");
    },
  },
  sql: {
    defaultClass: "desk-inline-icon desk-icon-sql",
    paths: [
      { tag: "path", attrs: { d: "m4 6 6 6-6 6m9 0h7", stroke: "currentColor", "stroke-width": "2",
        "stroke-linecap": "round", "stroke-linejoin": "round" } },
    ],
  },
  diagram: {
    defaultClass: "desk-inline-icon desk-icon-diagram",
    paths: [
      { tag: "path", attrs: { d: "M9 3h6v5H9zM3 16h6v5H3zm12 0h6v5h-6zM12 8v4m-6 4v-4h12v4",
        stroke: "currentColor", "stroke-width": "2", "stroke-linejoin": "round" } },
    ],
  },
  export: {
    defaultClass: "desk-inline-icon desk-icon-export",
    paths: [
      { tag: "path", attrs: { d: "M12 15V3m-4 4 4-4 4 4M7 10H4v11h16V10h-3", stroke: "currentColor", "stroke-width": "1.9",
        "stroke-linecap": "round", "stroke-linejoin": "round" } },
    ],
  },
  undo: {
    defaultClass: "desk-icon-undo",
    size: "22",
    svgAttrs: {
      stroke: "currentColor",
      "stroke-width": "2.1",
      "stroke-linecap": "round",
      "stroke-linejoin": "round",
      "shape-rendering": "geometricPrecision",
      "mirror-in-rtl": "true",
    },
    paths: [
      { tag: "path", attrs: { d: "M8.5 2L3 7.5L8.5 13" } },
      { tag: "path", attrs: { d: "M3.5 7.5H13.5C17.8 7.5 21 10.3 21 14.5C21 18.7 17.8 21.5 13.5 21.5C10.5 21.5 8.2 20.1 7.1 17.6" } },
    ],
  },
  undock: {
    defaultClass: "desk-inline-icon desk-icon-undock",
    paths: [
      { tag: "path", attrs: { d: "M6 18 18 6M7 6h11v11", stroke: "currentColor", "stroke-width": "2",
        "stroke-linecap": "round", "stroke-linejoin": "round" } },
    ],
  },
  redo: {
    defaultClass: "desk-icon-redo",
    size: "22",
    svgAttrs: {
      stroke: "currentColor",
      "stroke-width": "2.1",
      "stroke-linecap": "round",
      "stroke-linejoin": "round",
      "shape-rendering": "geometricPrecision",
    },
    paths: [
      { tag: "path", attrs: { d: "M 15.5 2 L 21 7.5 L 15.5 13" } },
      { tag: "path", attrs: { d: "M 20.5 7.5 H 10.5 C 6.2 7.5, 3 10.3, 3 14.5 C 3 18.7, 6.2 21.5, 10.5 21.5 C 13.4 21.5, 15.7 20.1, 16.9 17.6" } },
    ],
  },
  refreshThin: {
    defaultClass: "desk-icon-refresh-thin",
    size: "22",
    svgAttrs: {
      stroke: "currentColor",
      "stroke-width": "1.8",
      "stroke-linecap": "round",
      "stroke-linejoin": "round",
    },
    paths: [
      { tag: "path", attrs: { d: "M20 5v5h-5m5 0a8 8 0 0 0-14.7-2.5M4 19v-5h5m-5 0a8 8 0 0 0 14.7 2.5" } },
    ],
  },
  search: {
    defaultClass: "desk-inline-icon desk-icon-search",
    paths: [
      { tag: "circle", attrs: { cx: "10.5", cy: "10.5", r: "6.5", stroke: "currentColor", "stroke-width": "2" } },
      { tag: "path", attrs: { d: "m15.2 15.2 5.3 5.3", stroke: "currentColor", "stroke-width": "2", "stroke-linecap": "round" } },
    ],
  },
  sortAsc: {
    defaultClass: "desk-col-sort-icon desk-col-sort-up-icon",
    size: "16",
    viewBox: "12 8 40 48",
    paths: [sortUpPath],
  },
  sortDesc: {
    defaultClass: "desk-col-sort-icon desk-col-sort-down-icon",
    size: "16",
    viewBox: "12 8 40 48",
    paths: [sortDownPath],
  },
  columnSort: {
    defaultClass: "desk-col-sort-icon",
    size: "16",
    viewBox: "12 8 40 48",
    paths: [sortUpPath, sortDownPath],
  },
  chevronDown: {
    defaultClass: "desk-inline-icon desk-icon-chevron-down",
    paths: [
      { tag: "path", attrs: { d: "m6 9 6 6 6-6", stroke: "currentColor", "stroke-width": "2", "stroke-linecap": "round", "stroke-linejoin": "round" } },
    ],
  },
  chevronUp: {
    defaultClass: "desk-inline-icon desk-icon-chevron-up",
    paths: [
      { tag: "path", attrs: { d: "m6 15 6-6 6 6", stroke: "currentColor", "stroke-width": "2", "stroke-linecap": "round", "stroke-linejoin": "round" } },
    ],
  },

  // 3-State Fullscreen Cycle Icons
  fullscreenExpand: {
    defaultClass: "desk-icon-expand",
    size: "20px",
    viewBox: "0 0 512 512",
    paths: [
      { tag: "path", attrs: { d: "M336,448h56a56,56,0,0,0,56-56V336" } },
      { tag: "path", attrs: { d: "M448,176V120a56,56,0,0,0-56-56H336" } },
      { tag: "path", attrs: { d: "M176,448H120a56,56,0,0,1-56-56V336" } },
      { tag: "path", attrs: { d: "M64,176V120a56,56,0,0,1,56-56h56" } },
    ],
  },
  fullscreenTitlebar: {
    defaultClass: "desk-icon-fullscreen-windowed",
    size: "20px",
    paths: [
      { tag: "rect", attrs: { x: "3", y: "3", width: "18", height: "18", stroke: "currentColor", "stroke-width": "1.8" } },
      { tag: "rect", attrs: { x: "7", y: "7", width: "10", height: "10", stroke: "currentColor", "stroke-width": "1.8" } },
    ],
  },
  fullscreenBorderless: {
    defaultClass: "desk-icon-fullscreen-borderless",
    size: "20px",
    paths: [
      { tag: "rect", attrs: { x: "3", y: "3", width: "18", height: "18", fill: "currentColor" } },
    ],
  },

  // Status & Drawer Action Icons
  power: {
    defaultClass: "desk-icon-power",
    size: "20px",
    viewBox: "0 0 512 512",
    paths: [
      { tag: "path", attrs: { d: "M378,108a191.41,191.41,0,0,1,70,148c0,106-86,192-192,192S64,362,64,256a192,192,0,0,1,69-148" } },
      { tag: "line", attrs: { x1: "256", y1: "64", x2: "256", y2: "256" } },
    ],
  },
  bot: {
    defaultClass: "desk-icon-bot",
    size: "20px",
    fill: "currentColor",
    paths: [
      { tag: "path", attrs: { "fill-rule": "evenodd", "clip-rule": "evenodd",
        d: "M12 2a1.25 1.25 0 0 1 1.25 1.25V4h2.5A4.25 4.25 0 0 1 20 8.25v2.5A4.25 4.25 0 0 1 15.75 15h-7.5A4.25 4.25 0 0 1 4 10.75v-2.5A4.25 4.25 0 0 1 8.25 4h2.5v-.75A1.25 1.25 0 0 1 12 2ZM9.25 8a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3Zm5.5 0a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3ZM4.75 16.5h14.5A2.75 2.75 0 0 1 22 19.25c0 2.65-4.3 4.75-10 4.75s-10-2.1-10-4.75a2.75 2.75 0 0 1 2.75-2.75Z" } },
    ],
  },
  plus: {
    defaultClass: "svgrepo-plus",
    size: "24",
    viewBox: "0 0 64 64",
    paths: [
      { tag: "circle", attrs: { cx: "32", cy: "32", r: "24", stroke: "inherit", "stroke-width": "2.88", "stroke-linecap": "round", "stroke-linejoin": "round" } },
      { tag: "line", attrs: { x1: "20", y1: "32", x2: "44", y2: "32", stroke: "inherit", "stroke-width": "2.88", "stroke-linecap": "round", "stroke-linejoin": "round" } },
      { tag: "line", attrs: { x1: "32", y1: "20", x2: "32", y2: "44", stroke: "inherit", "stroke-width": "2.88", "stroke-linecap": "round", "stroke-linejoin": "round" } },
    ],
  },
  minus: {
    defaultClass: "svgrepo-minus",
    size: "24",
    paths: [
      { tag: "path", attrs: { d: "M7 12L17 12", stroke: "currentColor", "stroke-width": "2", "stroke-linecap": "round", "stroke-linejoin": "round" } },
    ],
  },
  trash: {
    defaultClass: "svgrepo-trash",
    size: "24",
    paths: [
      { tag: "path", attrs: { d: "M8 1.5V2.5H3C2.44772 2.5 2 2.94772 2 3.5V4.5C2 5.05228 2.44772 5.5 3 5.5H21C21.5523 5.5 22 5.05228 22 4.5V3.5C22 2.94772 21.5523 2.5 21 2.5H16V1.5C16 0.947715 15.5523 0.5 15 0.5H9C8.44772 0.5 8 0.947715 8 1.5Z", fill: "currentColor" } },
      { tag: "path", attrs: { d: "M3.9231 7.5H20.0767L19.1344 20.2216C19.0183 21.7882 17.7135 23 16.1426 23H7.85724C6.28636 23 4.98148 21.7882 4.86544 20.2216L3.9231 7.5Z", fill: "currentColor" } },
    ],
  },
  switchProfile: {
    defaultClass: "svgrepo-switch",
    size: "24",
    viewBox: "0 0 64 64",
    paths: [
      { tag: "polyline", attrs: { points: "48 12 56 20 48 28", stroke: "currentColor", "stroke-width": "3.7119999999999997", "stroke-linecap": "round", "stroke-linejoin": "round" } },
      { tag: "polyline", attrs: { points: "48 36 56 44 48 52", stroke: "currentColor", "stroke-width": "3.7119999999999997", "stroke-linecap": "round", "stroke-linejoin": "round" } },
      { tag: "path", attrs: { d: "M56 20H40c-12 0-12 24-24 24H8", stroke: "currentColor", "stroke-width": "3.7119999999999997", "stroke-linecap": "round", "stroke-linejoin": "round" } },
      { tag: "path", attrs: { d: "M8 20h8c12 0 12 24 24 24h16", stroke: "currentColor", "stroke-width": "3.7119999999999997", "stroke-linecap": "round", "stroke-linejoin": "round" } },
    ],
  },

  // Two-State Password Visibility Icons
  eyeOff: {
    defaultClass: "desk-icon-eye-off",
    size: "18",
    paths: [
      { tag: "path", attrs: { d: "M9.8 6.2A11 11 0 0 1 12 6c6 0 10 6 10 6a17 17 0 0 1-3.1 3.4M15.6 17.3a10 10 0 0 1-3.6.7c-6 0-10-6-10-6a17 17 0 0 1 4.3-4.2m3.5 3.5a2.5 2.5 0 0 0 2.9 2.9",
        stroke: "currentColor", "stroke-width": "1.6", "stroke-linecap": "round", "stroke-linejoin": "round" } },
      { tag: "line", attrs: { x1: "3", y1: "3", x2: "21", y2: "21", stroke: "currentColor",
        "stroke-width": "1.6", "stroke-linecap": "round" } },
    ],
  },
  eyeOpen: {
    defaultClass: "desk-icon-eye-open",
    size: "18",
    paths: [
      { tag: "path", attrs: { d: "M2 12s4-6 10-6 10 6 10 6-4 6-10 6-10-6-10-6Z", stroke: "currentColor", "stroke-width": "1.6" } },
      { tag: "circle", attrs: { cx: "12", cy: "12", r: "2.5", stroke: "currentColor", "stroke-width": "1.6" } },
    ],
  },

  // Activity Rail & Watermark Icons
  settings: {
    defaultClass: "desk-rail-icon desk-rail-icon-settings",
    size: "34",
    paths: [
      { tag: "path", attrs: { "fill-rule": "evenodd", "clip-rule": "evenodd", d: "M14.2788 2.15224C13.9085 2 13.439 2 12.5 2C11.561 2 11.0915 2 10.7212 2.15224C10.2274 2.35523 9.83509 2.74458 9.63056 3.23463C9.53719 3.45834 9.50065 3.7185 9.48635 4.09799C9.46534 4.65568 9.17716 5.17189 8.69017 5.45093C8.20318 5.72996 7.60864 5.71954 7.11149 5.45876C6.77318 5.2813 6.52789 5.18262 6.28599 5.15102C5.75609 5.08178 5.22018 5.22429 4.79616 5.5472C4.47814 5.78938 4.24339 6.1929 3.7739 6.99993C3.30441 7.80697 3.06967 8.21048 3.01735 8.60491C2.94758 9.1308 3.09118 9.66266 3.41655 10.0835C3.56506 10.2756 3.77377 10.437 4.0977 10.639C4.57391 10.936 4.88032 11.4419 4.88029 12C4.88026 12.5581 4.57386 13.0639 4.0977 13.3608C3.77372 13.5629 3.56497 13.7244 3.41645 13.9165C3.09108 14.3373 2.94749 14.8691 3.01725 15.395C3.06957 15.7894 3.30432 16.193 3.7738 17C4.24329 17.807 4.47804 18.2106 4.79606 18.4527C5.22008 18.7756 5.75599 18.9181 6.28589 18.8489C6.52778 18.8173 6.77305 18.7186 7.11133 18.5412C7.60852 18.2804 8.2031 18.27 8.69012 18.549C9.17714 18.8281 9.46533 19.3443 9.48635 19.9021C9.50065 20.2815 9.53719 20.5417 9.63056 20.7654C9.83509 21.2554 10.2274 21.6448 10.7212 21.8478C11.0915 22 11.561 22 12.5 22C13.439 22 13.9085 22 14.2788 21.8478C14.7726 21.6448 15.1649 21.2554 15.3694 20.7654C15.4628 20.5417 15.4994 20.2815 15.5137 19.902C15.5347 19.3443 15.8228 18.8281 16.3098 18.549C16.7968 18.2699 17.3914 18.2804 17.8886 18.5412C18.2269 18.7186 18.4721 18.8172 18.714 18.8488C19.2439 18.9181 19.7798 18.7756 20.2038 18.4527C20.5219 18.2105 20.7566 17.807 21.2261 16.9999C21.6956 16.1929 21.9303 15.7894 21.9827 15.395C22.0524 14.8691 21.9088 14.3372 21.5835 13.9164C21.4349 13.7243 21.2262 13.5628 20.9022 13.3608C20.4261 13.0639 20.1197 12.558 20.1197 11.9999C20.1197 11.4418 20.4261 10.9361 20.9022 10.6392C21.2263 10.4371 21.435 10.2757 21.5836 10.0835C21.9089 9.66273 22.0525 9.13087 21.9828 8.60497C21.9304 8.21055 21.6957 7.80703 21.2262 7C20.7567 6.19297 20.522 5.78945 20.2039 5.54727C19.7799 5.22436 19.244 5.08185 18.7141 5.15109C18.4722 5.18269 18.2269 5.28136 17.8887 5.4588C17.3915 5.71959 16.7969 5.73002 16.3099 5.45096C15.8229 5.17191 15.5347 4.65566 15.5136 4.09794C15.4993 3.71848 15.4628 3.45833 15.3694 3.23463C15.1649 2.74458 14.7726 2.35523 14.2788 2.15224ZM12.5 15C14.1695 15 15.5228 13.6569 15.5228 12C15.5228 10.3431 14.1695 9 12.5 9C10.8305 9 9.47716 10.3431 9.47716 12C9.47716 13.6569 10.8305 15 12.5 15Z", fill: "currentColor" } },
    ],
  },
  uploads: {
    defaultClass: "desk-rail-icon",
    size: "30",
    paths: [
      { tag: "path", attrs: { d: "M3 7a2 2 0 0 1 2-2h4l2.2 2.5H19a2 2 0 0 1 2 2V18a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z", stroke: "currentColor", "stroke-width": "1.8", "stroke-linejoin": "round" } },
    ],
  },
  user: {
    defaultClass: "desk-rail-icon desk-rail-icon-user",
    size: "26",
    fill: "currentColor",
    viewBox: "0 0 512 512",
    paths: [
      { tag: "path", attrs: { "fill-rule": "evenodd", "clip-rule": "evenodd", d: "M 256,13.25 A 242.75,242.75 0 1,1 256,498.75 A 242.75,242.75 0 1,1 256,13.25 Z M 256,106.79 A 93.25,93.25 0 1,0 256,293.29 A 93.25,93.25 0 1,0 256,106.79 Z M 96.65,368.70 A 9.00,9.00 0 0,0 95.70,380.67 A 201.63,201.63 0 0,0 416.30,380.67 A 9.00,9.00 0 0,0 415.35,368.70 A 231.18,231.18 0 0,0 96.65,368.70 Z" } },
    ],
  },
  brandWatermark: {
    defaultClass: "desk-rail-watermark",
    custom: renderBrandWatermark,
  },

  // Supporting Application Icons
  datagrabEmblem: {
    defaultClass: "desk-brand-badge",
    viewBox: "0 0 64 64",
    paths: [
      { tag: "circle", attrs: { cx: "32", cy: "32", r: "32", fill: "var(--grex-accent)" } },
      { tag: "path", attrs: { d: "M14 25C14 19.5 22 15 32 15s18 4.5 18 10-8 10-18 10-18-4.5-18-10Z", fill: "#000000" } },
      { tag: "path", attrs: { d: "M14 32v3c0 5.5 8 10 18 10s18-4.5 18-10v-3c-2.6 4.4-9.6 7-18 7s-15.4-2.6-18-7Zm0 9v3c0 5.5 8 10 18 10s18-4.5 18-10v-3c-2.6 4.4-9.6 7-18 7s-15.4-2.6-18-7Z", fill: "#000000" } },
      { tag: "path", attrs: { d: "M40.23,17.98 L37.0,21.44 L29.98,21.44 L27.28,24.89 L30.25,28.57 L36.19,28.57 L36.73,26.72 L31.33,26.72 L34.57,23.28 L41.59,23.28 L39.43,32.02 L27.82,32.02 L22.42,24.89 L28.36,17.98 Z", fill: "var(--grex-accent)" } },
    ],
  },
  padlockLocked: {
    defaultClass: "desk-inline-icon",
    fill: "currentColor",
    viewBox: "0 0 32 32",
    paths: [
      { tag: "path", attrs: { d: "m0 0h32v32h-32z", fill: "none" } },
      { tag: "path", attrs: { d: "M16 0c4.4076599 0 8 3.42127627 8 7.66666667V10c3.3137085 0 6 2.6862915 6 6v10c0 3.3137085-2.6862915 6-6 6H8c-3.3137085 0-6-2.6862915-6-6V16c0-3.3133738 2.68574884-5.9994573 5.99899587-5.9999999L8 7.66666667C8 3.42127627 11.5923401 0 16 0zm8 12H8c-2.14219539 0-3.89107888 1.6839685-3.99510469 3.8003597L4 16v10c0 2.1421954 1.68396847 3.8910789 3.80035966 3.9951047L8 30h16c2.1421954 0 3.8910789-1.6839685 3.9951047-3.8003597L28 26V16c0-2.1421954-1.6839685-3.8910789-3.8003597-3.9951047L24 12zm-8-10c-3.2487737 0-5.8780434 2.43374663-5.9958776 5.45495477L10 7.66666667V10h12V7.66666667C22 4.53705308 19.3137085 2 16 2zm3.5355339 15.4644661c.3905243.3905243.3905243 1.0236893 0 1.4142136l-5.6568542 5.6568542c-.3905243.3905243-1.0236893.3905243-1.4142136 0s-.3905243-1.0236893 0-1.4142136l5.6568542-5.6568542c.3905243-.3905243 1.0236893-.3905243 1.4142136 0z", fill: "currentColor", "fill-rule": "nonzero" } },
    ],
  },
  padlockUnlocked: {
    defaultClass: "desk-inline-icon",
    fill: "currentColor",
    viewBox: "0 0 32 32",
    paths: [
      { tag: "path", attrs: { d: "M0 0h32v32H0z", fill: "none" } },
      { tag: "path", attrs: { d: "M20 11V6a6 6 0 0 1 12 0v1.5a1 1 0 0 1-2 0V6a4 4 0 0 0-8 0v5h-2Zm-12-1h14a6 6 0 0 1 6 6v10a6 6 0 0 1-6 6H8a6 6 0 0 1-6-6V16a6 6 0 0 1 6-6Zm0 2a4 4 0 0 0-4 4v10a4 4 0 0 0 4 4h14a4 4 0 0 0 4-4V16a4 4 0 0 0-4-4H8Zm9.5355339 5.4644661c.3905243.3905243.3905243 1.0236893 0 1.4142136l-5.6568542 5.6568542c-.3905243.3905243-1.0236893.3905243-1.4142136 0s-.3905243-1.0236893 0-1.4142136l5.6568542-5.6568542c.3905243-.3905243 1.0236893-.3905243 1.4142136 0Z", fill: "currentColor", "fill-rule": "nonzero" } },
    ],
  },
  confirmCheck: {
    defaultClass: "desk-icon-confirm-check",
    size: "18",
    paths: [
      { tag: "path", attrs: { d: "m6 12 4 4 8-8", stroke: "currentColor", "stroke-width": "3", "stroke-linecap": "round", "stroke-linejoin": "round" } },
    ],
  },
  creditsPlayback: {
    defaultClass: "desk-icon-credits-playback",
    size: "16",
    fill: "currentColor",
    paths: [
      { tag: "rect", attrs: { x: "6", y: "4", width: "4", height: "16" } },
      { tag: "rect", attrs: { x: "14", y: "4", width: "4", height: "16" } },
      { tag: "path", attrs: { d: "M6 4l14 8-14 8Z" } },
    ],
    post: (svg) => {
      for (const bar of svg.querySelectorAll("rect")) bar.setAttribute("rx", "1");
    },
  },
  splashDots: {
    defaultClass: "desk-splash-dots",
    size: "84",
    fill: "var(--grex-accent)",
    viewBox: "0 0 84 20",
    svgAttrs: { height: "20" },
    paths: [12, 32, 52, 72].map((cx) => ({ tag: "circle", attrs: { cx, cy: "12", r: "4" } })),
  },
  uploadCloud: {
    defaultClass: "desk-icon-upload-cloud",
    size: "48",
    fill: "var(--grex-accent)",
    paths: [
      { tag: "path", attrs: { "fill-rule": "evenodd",
        d: "M7 18a5 5 0 1 1 .8-9.9A6 6 0 0 1 19.3 10 4 4 0 0 1 19 18h-5v-4.6l1.8 1.8 1.4-1.4L13 9.6l-4.2 4.2 1.4 1.4 1.8-1.8V18H7Z" } },
    ],
  },
  paperclip: {
    defaultClass: "desk-icon-paperclip",
    size: "18",
    svgAttrs: { stroke: "currentColor", "stroke-width": "1.8", "stroke-linecap": "round" },
    paths: [
      { tag: "path", attrs: { d: "m10 14 6.8-6.8a2 2 0 0 0-2.8-2.8l-8 8a4 4 0 0 0 5.7 5.7l8-8" } },
    ],
  },
  themeSwatch: {
    defaultClass: "desk-theme-swatch",
    size: "16",
    viewBox: "0 0 16 16",
    paths: [
      { tag: "path", attrs: { d: "M8 0a8 8 0 0 0 0 16Z", fill: "var(--grex-base)" } },
      { tag: "path", attrs: { d: "M8 0a8 8 0 0 1 0 16Z", fill: "var(--grex-accent)" } },
    ],
  },
  themeFavorite: {
    defaultClass: "desk-icon-theme-favorite",
    size: "16",
    svgAttrs: { stroke: "currentColor", "stroke-width": "1.7", "stroke-linejoin": "round" },
    paths: [
      { tag: "path", attrs: { d: "M12 20.5 4.3 13a4.6 4.6 0 0 1 6.5-6.5L12 7.7l1.2-1.2a4.6 4.6 0 0 1 6.5 6.5Z" } },
    ],
  },
  erPrimaryKey: {
    defaultClass: "desk-icon-er-pk",
    size: "12",
    viewBox: "0 0 16 16",
    paths: [
      { tag: "path", attrs: { d: "M9.5 2a3.5 3.5 0 0 1 0 7 3.5 3.5 0 0 1-1.3-.25L4 13H2v-2l4.25-4.2A3.5 3.5 0 0 1 9.5 2Zm1 3.25h.01",
        fill: "none", stroke: "currentColor", "stroke-width": "1.5", "stroke-linecap": "round", "stroke-linejoin": "round" } },
    ],
  },
  erForeignKey: {
    defaultClass: "desk-icon-er-fk",
    size: "12",
    viewBox: "0 0 16 16",
    paths: [
      { tag: "path", attrs: { d: "M6.75 5.25 9 3a2.83 2.83 0 0 1 4 4l-2.25 2.25M9.25 10.75 7 13a2.83 2.83 0 0 1-4-4l2.25-2.25m.5 3.5 4.5-4.5",
        fill: "none", stroke: "currentColor", "stroke-width": "1.5", "stroke-linecap": "round", "stroke-linejoin": "round" } },
    ],
  },
  settingsCategoryStartup: {
    defaultClass: "desk-icon-settings-cat",
    size: "15",
    svgAttrs: { stroke: "currentColor", "stroke-width": "2", "stroke-linecap": "round", "stroke-linejoin": "round" },
    paths: [{ tag: "path", attrs: { d: "M12 2v10M18.4 6.6a9 9 0 1 1-12.77.04" } }],
  },
  settingsCategoryThemes: {
    defaultClass: "desk-icon-settings-cat",
    size: "15",
    svgAttrs: { stroke: "currentColor", "stroke-width": "2", "stroke-linecap": "round", "stroke-linejoin": "round" },
    paths: [{ tag: "path", attrs: { d: "M12 3a9 9 0 1 0 0 18h1a1.5 1.5 0 0 0 1-2.6 1.5 1.5 0 0 1 1.1-2.6h2.4A3.5 3.5 0 0 0 21 12a9 9 0 0 0-9-9ZM7.5 12h.01M10 7.5h.01m4 0h.01m3 4h.01" } }],
  },
  settingsCategoryConnection: {
    defaultClass: "desk-icon-settings-cat",
    size: "15",
    svgAttrs: { stroke: "currentColor", "stroke-width": "2", "stroke-linecap": "round", "stroke-linejoin": "round" },
    paths: [{ tag: "path", attrs: { d: "M8 3v5m8-5v5M6 8h12v3a6 6 0 0 1-12 0V8Zm6 9v4" } }],
  },
  settingsCategoryTransfers: {
    defaultClass: "desk-icon-settings-cat",
    size: "15",
    svgAttrs: { stroke: "currentColor", "stroke-width": "2", "stroke-linecap": "round", "stroke-linejoin": "round" },
    paths: [{ tag: "path", attrs: { d: "M7 21V4m-4 4 4-4 4 4m6-5v17m-4-4 4 4 4-4" } }],
  },
  settingsCategoryUploads: {
    defaultClass: "desk-icon-settings-cat",
    size: "15",
    svgAttrs: { stroke: "currentColor", "stroke-width": "2", "stroke-linecap": "round", "stroke-linejoin": "round" },
    paths: [{ tag: "path", attrs: { d: "M6 17a4 4 0 0 1-.7-7.9 6 6 0 0 1 11.5-.9A4.5 4.5 0 0 1 18 17m-6-5v9m-3-6 3-3 3 3" } }],
  },
  settingsCategoryGrid: {
    defaultClass: "desk-icon-settings-cat",
    size: "15",
    svgAttrs: { stroke: "currentColor", "stroke-width": "2", "stroke-linecap": "round", "stroke-linejoin": "round" },
    paths: [{ tag: "path", attrs: { d: "M3 5h18v14H3zM3 10h18M3 14h18M9 5v14m6-14v14" } }],
  },
  settingsCategorySql: {
    defaultClass: "desk-icon-settings-cat",
    size: "15",
    svgAttrs: { stroke: "currentColor", "stroke-width": "2", "stroke-linecap": "round", "stroke-linejoin": "round" },
    paths: [{ tag: "path", attrs: { d: "M9 5 3 12l6 7m6-14 6 7-6 7m-2-16-2 18" } }],
  },
  settingsCategorySafety: {
    defaultClass: "desk-icon-settings-cat",
    size: "15",
    svgAttrs: { stroke: "currentColor", "stroke-width": "2", "stroke-linecap": "round", "stroke-linejoin": "round" },
    paths: [{ tag: "path", attrs: { d: "M2 6h20v12H2zM6 10h.01m4 0h.01m4 0h.01m4 0h.01M7 14h10" } }],
  },
  connectionStatus: {
    defaultClass: "desk-footer-conn-icon",
    paths: [
      { tag: "circle", attrs: { cx: "12", cy: "12", r: "10", fill: "currentColor" } },
      { tag: "path", attrs: { d: "m7.5 12 3 3 6-6", stroke: "var(--grex-accent-text)", "stroke-width": "2.2",
        "stroke-linecap": "round", "stroke-linejoin": "round" } },
    ],
  },
  connectionPen: {
    defaultClass: "desk-inline-icon",
    paths: [
      { tag: "path", attrs: { d: "M17.1 2.9a2.8 2.8 0 0 1 4 4l-12 12-5.6 1.6a.8.8 0 0 1-1-1l1.6-5.6z", fill: "currentColor" } },
    ],
  },
  brand: {
    defaultClass: "desk-brand-mark",
    paths: [
      { tag: "path", attrs: { d: "M12 0.8 22 6.5v11L12 23.2 2 17.5v-11Zm0 4L5.5 8.5v7L12 19.2l6.5-3.7v-4.8H12v3h3.4v.2L12 15.8l-3.5-2V10l3.5-2 3 1.7 1.7-2.1Z", fill: "currentColor", "fill-rule": "evenodd" } },
    ],
  },
  database: {
    defaultClass: "desk-inline-icon",
    paths: [
      { tag: "path", attrs: { d: "M3 5.5a9 3.5 0 1 0 18 0 9 3.5 0 1 0-18 0Z", fill: "currentColor" } },
      { tag: "path", attrs: { d: "M3 8.5c2 1.5 5.3 2.5 9 2.5s7-1 9-2.5V12c0 2-4 3.5-9 3.5S3 14 3 12Zm0 6.5c2 1.5 5.3 2.5 9 2.5s7-1 9-2.5v3.5c0 2-4 3.5-9 3.5s-9-1.5-9-3.5Z", fill: "currentColor" } },
    ],
  },
  tableGrid: {
    defaultClass: "desk-db-table-icon",
    size: "16",
    paths: [
      { tag: "path", attrs: { d: "M3 4h18v16H3zM3 9h18M3 14h18M9 9v11m6-11v11", stroke: "currentColor", "stroke-width": "2", "stroke-linejoin": "round" } },
    ],
  },
  columnGrid: {
    defaultClass: "desk-inline-icon",
    paths: [
      { tag: "path", attrs: { d: "M3 4h18v16H3zM9 4v16m6-16v16", stroke: "currentColor", "stroke-width": "2", "stroke-linejoin": "round" } },
    ],
  },
  key: {
    defaultClass: "desk-inline-icon desk-db-picker-key",
    paths: [
      { tag: "path", attrs: { d: "M15 3a5.5 5.5 0 1 1-2 10.6L7 20H4v-3l6.1-6.1A5.5 5.5 0 0 1 15 3Zm2 4h.01", stroke: "currentColor", "stroke-width": "2", "stroke-linecap": "round", "stroke-linejoin": "round" } },
    ],
  },
  home: {
    defaultClass: "desk-rail-icon",
    paths: [
      { tag: "path", attrs: { d: "M 228.46 84.09 A 44.00 44.00 0 0 1 283.54 84.09 L 404.05 180.79 A 64.00 64.00 0 0 1 428.00 230.70 L 428.00 382.00 A 66.00 66.00 0 0 1 362.00 448.00 L 326.00 448.00 A 4.00 4.00 0 0 1 322.00 444.00 L 322.00 312.00 A 66.00 66.00 0 0 0 190.00 312.00 L 190.00 444.00 A 4.00 4.00 0 0 1 186.00 448.00 L 150.00 448.00 A 66.00 66.00 0 0 1 84.00 382.00 L 84.00 230.70 A 64.00 64.00 0 0 1 107.95 180.79 Z" } },
    ],
  },
  cog: {
    defaultClass: "desk-inline-icon",
    paths: [
      { tag: "path", attrs: { "fill-rule": "evenodd", d: "M 376.000 123.915 L 376.000 38.000 A 38.000 38.000 0 0 1 414.000 0.000 L 586.000 0.000 A 38.000 38.000 0 0 1 624.000 38.000 L 624.000 123.915 A 396.000 396.000 0 0 1 678.251 146.386 L 739.002 85.635 A 38.000 38.000 0 0 1 792.742 85.635 L 914.365 207.258 A 38.000 38.000 0 0 1 914.365 260.998 L 853.614 321.749 A 396.000 396.000 0 0 1 876.085 376.000 L 962.000 376.000 A 38.000 38.000 0 0 1 1000.000 414.000 L 1000.000 586.000 A 38.000 38.000 0 0 1 962.000 624.000 L 876.085 624.000 A 396.000 396.000 0 0 1 853.614 678.251 L 914.365 739.002 A 38.000 38.000 0 0 1 914.365 792.742 L 792.742 914.365 A 38.000 38.000 0 0 1 739.002 914.365 L 678.251 853.614 A 396.000 396.000 0 0 1 624.000 876.085 L 624.000 962.000 A 38.000 38.000 0 0 1 586.000 1000.000 L 414.000 1000.000 A 38.000 38.000 0 0 1 376.000 962.000 L 376.000 876.085 A 396.000 396.000 0 0 1 321.749 853.614 L 260.998 914.365 A 38.000 38.000 0 0 1 207.258 914.365 L 85.635 792.742 A 38.000 38.000 0 0 1 85.635 739.002 L 146.386 678.251 A 396.000 396.000 0 0 1 123.915 624.000 L 38.000 624.000 A 38.000 38.000 0 0 1 0.000 586.000 L 0.000 414.000 A 38.000 38.000 0 0 1 38.000 376.000 L 123.915 376.000 A 396.000 396.000 0 0 1 146.386 321.749 L 85.635 260.998 A 38.000 38.000 0 0 1 85.635 207.258 L 207.258 85.635 A 38.000 38.000 0 0 1 260.998 85.635 L 321.749 146.386 A 396.000 396.000 0 0 1 376.000 123.915 Z M 708.000 500.000 A 208.000 208.000 0 1 0 292.000 500.000 A 208.000 208.000 0 1 0 708.000 500.000 Z M 625.000 500.000 A 125.000 125.000 0 1 1 375.000 500.000 A 125.000 125.000 0 1 1 625.000 500.000 Z" } },
    ],
  },
  sqlDocument: {
    defaultClass: "desk-db-sql-icon",
    size: "16",
    paths: [
      { tag: "path", attrs: { d: "M6 3h8l4 4v14H6zM14 3v5h4M10.5 11l-2 2 2 2m3-4 2 2-2 2", stroke: "currentColor", "stroke-width": "1.6", "stroke-linecap": "round", "stroke-linejoin": "round" } },
    ],
  },
  plug: {
    defaultClass: "desk-inline-icon",
    paths: [
      // DbGate's connection icon is Pictogrammers' mdi-connection.
      { tag: "path", attrs: { d: "M21.4 7.5C22.2 8.3 22.2 9.6 21.4 10.3L18.6 13.1L10.8 5.3L13.6 2.5C14.4 1.7 15.7 1.7 16.4 2.5L18.2 4.3L21.2 1.3L22.6 2.7L19.6 5.7L21.4 7.5M15.6 13.3L14.2 11.9L11.4 14.7L9.3 12.6L12.1 9.8L10.7 8.4L7.9 11.2L6.4 9.8L3.6 12.6C2.8 13.4 2.8 14.7 3.6 15.4L5.4 17.2L1.4 21.2L2.8 22.6L6.8 18.6L8.6 20.4C9.4 21.2 10.7 21.2 11.4 20.4L14.2 17.6L12.8 16.2L15.6 13.3Z", fill: "currentColor" } },
    ],
  },
  about: {
    defaultClass: "desk-inline-icon",
    paths: [
      { tag: "circle", attrs: { cx: "12", cy: "12", r: "12", fill: "#074e42" } },
      { tag: "circle", attrs: { cx: "12", cy: "12", r: "11", stroke: "#34d399", "stroke-width": "0.5" } },
      { tag: "path", attrs: { d: "M5.5 14.8c1.5 1.3 4 1.9 6.5 1.9s5-.6 6.5-1.9v1.7c0 1.5-2.9 2.8-6.5 2.8s-6.5-1.3-6.5-2.8Z", fill: "#34d399" } },
      { tag: "path", attrs: { d: "M5.5 11.5c1.5 1.3 4 1.9 6.5 1.9s5-.6 6.5-1.9v1.7c0 1.5-2.9 2.8-6.5 2.8s-6.5-1.3-6.5-2.8Z", fill: "#5eead4" } },
      { tag: "path", attrs: { d: "M5.5 8.7c0-2.2 2.9-4 6.5-4s6.5 1.8 6.5 4v1.2c0 1.5-2.9 2.8-6.5 2.8s-6.5-1.3-6.5-2.8Z", fill: "#a7f3d0" } },
      { tag: "path", attrs: { d: "M14.3 7.2a3.05 3.05 0 1 0 .5 3.9V8.6h-2.9v1.2h1.6v.8a1.7 1.7 0 1 1-.1-2.5Z", fill: "#074e42" } },
    ],
  },
  lock: {
    defaultClass: "desk-inline-icon",
    paths: [
      { tag: "path", attrs: { d: "M7 10V7a5 5 0 0 1 10 0v3M5 10h14v11H5z", stroke: "currentColor", "stroke-width": "2", "stroke-linejoin": "round" } },
    ],
  },
  theme: {
    defaultClass: "desk-inline-icon",
    paths: [
      { tag: "circle", attrs: { cx: "12", cy: "12", r: "8.5", stroke: "currentColor", "stroke-width": "1.8" } },
      { tag: "path", attrs: { d: "M12 3.5a8.5 8.5 0 0 0 0 17Z", fill: "currentColor" } },
    ],
  },
  addConnection: {
    defaultClass: "desk-inline-icon",
    paths: [
      { tag: "path", attrs: { d: "M12 1a11 11 0 1 0 0 22 11 11 0 0 0 0-22Zm0 4.5a1.25 1.25 0 0 1 1.25 1.25v4h4a1.25 1.25 0 0 1 0 2.5h-4v4a1.25 1.25 0 0 1-2.5 0v-4h-4a1.25 1.25 0 0 1 0-2.5h4v-4A1.25 1.25 0 0 1 12 5.5Z", fill: "currentColor", "fill-rule": "evenodd" } },
    ],
  },
  history: {
    defaultClass: "desk-inline-icon",
    paths: [
      { tag: "path", attrs: { d: "M3 5v5h5m-4.7 0A9 9 0 1 1 4.4 17M12 7v5l3 2", stroke: "currentColor", "stroke-width": "2", "stroke-linecap": "round", "stroke-linejoin": "round" } },
    ],
  },
  settingsOutline: {
    defaultClass: "desk-inline-icon",
    paths: [
      { tag: "path", attrs: { d: "M10.25 1.6h3.5l.2 2.5 2.35.95 1.9-1.65 2.45 2.45-1.65 1.9.95 2.35 2.5.2v3.5l-2.5.2-.95 2.35 1.65 1.9-2.45 2.45-1.9-1.65-2.35.95-.2 2.5h-3.5l-.2-2.5-2.35-.95-1.9 1.65-2.45-2.45 1.65-1.9-.95-2.35-2.5-.2v-3.5l2.5-.2.95-2.35-1.65-1.9L5.8 3.4l1.9 1.65 2.35-.95Z", stroke: "currentColor", "stroke-width": "1.45", "stroke-linejoin": "round" } },
      { tag: "circle", attrs: { cx: "12", cy: "12", r: "3.4", stroke: "currentColor", "stroke-width": "1.75" } },
    ],
  },
  settingsSolid: {
    defaultClass: "desk-inline-icon",
    paths: [
      { tag: "path", attrs: { d: "M10 2h4l.8 3.1 2.1 1.2 3.1-.9 2 3.5-2.2 2.2v1.8l2.2 2.2-2 3.5-3.1-.9-2.1 1.2L14 22h-4l-.8-3.1-2.1-1.2-3.1.9-2-3.5 2.2-2.2v-1.8L2 8.9l2-3.5 3.1.9 2.1-1.2Zm2 6.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7Z", fill: "currentColor", "fill-rule": "evenodd", "stroke-linejoin": "round" } },
    ],
  },
};

const ICON_ALIASES = Object.freeze({
  terminal: "sql",
  hierarchy: "diagram",
  share: "export",
  arrowUpRight: "undock",
  expand: "fullscreenExpand",
  fullscreenWindowed: "fullscreenTitlebar",
  connectionPlus: "plus",
  connectionMinus: "minus",
  connectionTrash: "trash",
  connectionSwitch: "switchProfile",
  eye: "eyeOpen",
  settingsRepo: "settings",
});

export const SETTINGS_CATEGORY_ICON_KEYS = Object.freeze({
  "On startup": "settingsCategoryStartup",
  Themes: "settingsCategoryThemes",
  Connection: "settingsCategoryConnection",
  "Exports & Imports": "settingsCategoryTransfers",
  Uploads: "settingsCategoryUploads",
  "Data Grid": "settingsCategoryGrid",
  "SQL Editor": "settingsCategorySql",
  "Keyboard & Safety": "settingsCategorySafety",
});

export const DESK_ICON_REGISTRY = Object.freeze(iconSpecs);
export const DESK_ICON_KEYS = Object.freeze(Object.keys(iconSpecs));

export function resolveDeskIconKey(name) {
  return ICON_ALIASES[name] || name;
}

function renderBrandWatermark(doc, className = "desk-rail-watermark") {
  const shape = (tag, attrs) => {
    const element = doc.createElementNS(SVG_NS, tag);
    for (const [attr, value] of Object.entries(attrs)) element.setAttribute(attr, value);
    return element;
  };
  const svg = shape("svg", {
    xmlns: SVG_NS,
    class: className,
    viewBox: "0 0 48 280",
    width: "48",
    height: "280",
    role: "img",
    "aria-label": "DATAGRAB",
    style: "margin-top: auto; color: var(--grex-accent); opacity: 0.55; width: 48px; height: 230px;",
  });
  const group = shape("g", { transform: "translate(33, 266) rotate(-90)" });
  const wordmark = shape("text", {
    x: "0",
    y: "0",
    "font-family": '"Segoe UI", Arial, sans-serif',
    "font-size": "25",
    "font-weight": "900",
    "letter-spacing": "0.16em",
    fill: "currentColor",
    opacity: "0.28",
  });
  wordmark.textContent = "DATAGRAB";
  group.appendChild(wordmark);
  svg.appendChild(group);
  return svg;
}

export function deskIcon(doc, name, className, size, fill, viewBox) {
  const key = resolveDeskIconKey(name);
  const spec = iconSpecs[key];
  if (!spec) {
    throw new Error(`Unknown DataGrab icon key "${name}".`);
  }
  if (spec.custom) {
    return spec.custom(doc, className ?? spec.defaultClass);
  }
  const resolvedClass = className !== undefined ? className : (spec.defaultClass ?? "desk-inline-icon");
  const resolvedSize = size !== undefined ? size : (spec.size ?? "14");
  const resolvedFill = fill !== undefined ? fill : (spec.fill ?? "none");
  const resolvedViewBox = viewBox !== undefined ? viewBox : (spec.viewBox ?? "0 0 24 24");
  const element = Icon({
    className: resolvedClass,
    attrs: spec.svgAttrs,
    props: { size: resolvedSize, fill: resolvedFill, viewBox: resolvedViewBox, paths: spec.paths },
  }, { document: doc }).element;
  spec.post?.(element, doc);
  return element;
}

export function datagrabBadge(doc, className, width, height = width) {
  const badge = deskIcon(doc, "datagrabEmblem", `desk-brand-badge ${className}`, String(width), "none", "0 0 64 64");
  badge.setAttribute("class", `desk-brand-badge ${className}`);
  badge.setAttribute("height", String(height));
  return badge;
}

export function deskSortIcon(doc) {
  const icon = deskIcon(doc, "columnSort", "desk-col-sort-icon", "16", "none", "12 8 40 48");
  const [up, down] = icon.querySelectorAll("path");
  up.setAttribute("class", "desk-col-sort-up");
  down.setAttribute("class", "desk-col-sort-down");
  return icon;
}

export function deskRailWatermark(doc) {
  return deskIcon(doc, "brandWatermark");
}

export function deskConfirmCheckIcon(doc, stroke = "#ffffff") {
  const icon = deskIcon(doc, "confirmCheck", "", "18");
  const path = icon.querySelector("path");
  if (path) path.setAttribute("stroke", stroke);
  return icon;
}

export function deskThemeSwatchIcon(doc, tokens, size = "16") {
  const icon = deskIcon(doc, "themeSwatch", "desk-theme-swatch", size, "none", "0 0 16 16");
  const [baseHalf, accentHalf] = icon.querySelectorAll("path");
  if (baseHalf) baseHalf.setAttribute("fill", tokens?.["--grex-base"] ?? "var(--grex-base)");
  if (accentHalf) accentHalf.setAttribute("fill", tokens?.["--grex-accent"] ?? "var(--grex-accent)");
  return icon;
}

export function deskSettingsCategoryIcon(doc, categoryName) {
  const key = SETTINGS_CATEGORY_ICON_KEYS[categoryName];
  if (!key) {
    throw new Error(`Unknown DataGrab settings category icon "${categoryName}".`);
  }
  return deskIcon(doc, key);
}

export function deskControlIcon(doc, name, stroke = "currentColor") {
  const key = resolveDeskIconKey(name);
  const bot = key === "bot";
  const className = key === "fullscreenExpand" ? "desk-icon-expand" : `desk-icon-${key}`;
  const svg = deskIcon(doc, key, className, "20px", bot ? "currentColor" : "none",
    bot ? "0 0 24 24" : "0 0 512 512");
  svg.setAttribute("xmlns", SVG_NS);
  if (!bot) {
    svg.removeAttribute("fill");
    const width = key === "fullscreenExpand" ? 32 : 55;
    for (const shape of svg.children) {
      shape.style.setProperty("fill", "none");
      shape.style.setProperty("stroke", stroke);
      shape.style.setProperty("stroke-linecap", "round");
      shape.style.setProperty("stroke-linejoin", "round");
      shape.style.setProperty("stroke-width", `${width}px`);
    }
  }
  const title = doc.createElementNS(SVG_NS, "title");
  title.textContent = { bot: "icon-bot", fullscreenExpand: "ionicons-v5-k", power: "ionicons-v5-p" }[key];
  svg.insertBefore(title, svg.firstChild);
  return svg;
}
