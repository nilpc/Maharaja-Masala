import type { SVGProps } from "react";

export type IconName =
  | "search"
  | "heart"
  | "user"
  | "bag"
  | "menu"
  | "box"
  | "leaf"
  | "pin"
  | "doc"
  | "arrow"
  | "chevron";

const PATHS: Record<IconName, string> = {
  search: "M17 17l5 5 M19 10.5a8.5 8.5 0 1 1-17 0 8.5 8.5 0 1 1 17 0",
  heart: "M12 21 3 12C-3 4 7 0 12 7 17 0 27 4 21 12Z",
  user: "M16 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0 M4 21a8 8 0 0 1 16 0",
  bag: "M4 7h16l1 14H3L4 7 M8 9V6a4 4 0 1 1 8 0v3",
  menu: "M2 5h20M2 12h20M2 19h20",
  box: "M12 2 2 7v10l10 5 10-5V7L12 2 M2 7l10 5 10-5 M12 12v10 M7 4.5l10 5",
  leaf: "M4 20 16 8M6 18C-2 4 16 7 21 2c0 13-2 20-15 16",
  pin: "M12 22S4 15 4 10a8 8 0 1 1 16 0c0 5-8 12-8 12M15 10a3 3 0 1 1-6 0 3 3 0 1 1 6 0",
  doc: "M5 3h10l4 4v14H5z M14 3v5h5 M9 12h6 M9 16h4",
  arrow: "M3 12h18m-7-7 7 7-7 7",
  chevron: "m5 9 7 7 7-7",
};

export function Icon({
  name,
  className,
  ...props
}: { name: IconName } & SVGProps<SVGSVGElement>) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className={className} {...props}>
      <path d={PATHS[name]} />
    </svg>
  );
}
