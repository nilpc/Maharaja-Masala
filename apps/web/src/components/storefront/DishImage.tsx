import type { CSSProperties } from "react";

export function DishImage({
  id,
  priority = false,
  style,
}: {
  id: number;
  priority?: boolean;
  style?: CSSProperties;
}) {
  return (
    <img
      className="dishImage"
      src={`/images/plate${id}.webp`}
      srcSet={`/images/plate${id}-512.webp 512w, /images/plate${id}.webp 960w`}
      sizes={priority
        ? "(max-width: 760px) 91vw, 45vw"
        : "auto, (max-width: 760px) 91vw, 30vw"}
      alt=""
      style={style}
      loading={priority ? "eager" : "lazy"}
      decoding="async"
    />
  );
}
