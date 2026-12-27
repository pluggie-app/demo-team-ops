import { raw, type Html } from "./html";

const PATHS = {
  today: "M4 5h16v15H4zM4 10h16M8 3v4M16 3v4M8 14h4",
  board: "M4 4h5v16H4zM11 4h5v11h-5zM18 4h2v7h-2",
  calendar: "M4 5h16v15H4zM4 10h16M8 3v4M16 3v4M9 10v10M15 10v10",
  customers: "M4 20V9l8-5 8 5v11zM9 20v-6h6v6",
  shifts: "M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM12 8v4l3 2",
  stock: "M4 8l8-4 8 4v9l-8 4-8-4zM4 8l8 4 8-4M12 12v9",
  approvals: "M5 4h14v16H5zM8.5 12l2.5 2.5L15.5 9",
  inbox: "M4 13l3-8h10l3 8v6H4zM4 13h5l1.5 2.5h3L15 13h5",
  audit: "M6 3h9l4 4v14H6zM9 9h6M9 13h7M9 17h5",
  team: "M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM3 20c0-4 2.5-6 6-6s6 2 6 6M16 5a3 3 0 0 1 0 6M17.5 14.5c2.3.6 3.5 2.4 3.5 5.5",
  account: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21c0-4.5 3-7 8-7s8 2.5 8 7",
  more: "M4 7h16M4 12h16M4 17h16",
  plus: "M12 5v14M5 12h14",
  minus: "M5 12h14",
  check: "M5 12.5l4.5 4.5L19 7",
  close: "M6 6l12 12M18 6L6 18",
  edit: "M4 20l1-4L16 5l3 3L8 19zM14 7l3 3",
  camera: "M4 8h4l1.5-3h5L16 8h4v11H4zM12 16.5a3.2 3.2 0 1 0 0-6.4 3.2 3.2 0 0 0 0 6.4z",
  pin: "M12 21s7-6.5 7-11.5a7 7 0 0 0-14 0C5 14.5 12 21 12 21zM12 12a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z",
  phone: "M6 3h4l1.5 5-2.5 1.5c1 2.5 3 4.5 5.5 5.5L16 12.5l5 1.5v4c0 2-1.5 3-3 3C10 21 3 14 3 6c0-1.5 1-3 3-3z",
  left: "M15 5l-7 7 7 7",
  right: "M9 5l7 7-7 7",
  alert: "M12 4l9 16H3zM12 10v4.5M12 17v.5",
  leave: "M14 4h6v16h-6M4 12h11M11 8l4 4-4 4",
  link: "M10 14a4 4 0 0 0 6 0l3-3a4 4 0 0 0-6-6l-1 1M14 10a4 4 0 0 0-6 0l-3 3a4 4 0 0 0 6 6l1-1",
  key: "M8 16a4 4 0 1 1 3.7-5.5H21v4h-3v3h-3v-3h-3.3A4 4 0 0 1 8 16z",
  tool: "M14.5 6.5a4 4 0 0 1 5-2.5l-2.5 2.5 1 2.5 2.5.5L23 7a4 4 0 0 1-5.5 4.5L9 20a2.1 2.1 0 0 1-3-3l8.5-8.5z",
  sun: "M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2",
} as const;
export type IconName = keyof typeof PATHS;

export const icon = (name: IconName): Html =>
  raw(
    `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="${PATHS[name]}"/></svg>`,
  );

/** The chevrons on the back of a works van. */
export const mark = (): Html =>
  raw(
    '<svg class="mark" viewBox="0 0 32 32" aria-hidden="true" focusable="false"><rect class="m-a" width="32" height="32" rx="5"/><path class="m-b" d="M16 5l12 9v6l-12-9-12 9v-6zM16 16l12 9v2h-6l-6-4.5L10 27H4v-2z"/></svg>',
  );
