export function SectionHeading({
  eyebrow,
  title,
  accent,
  level = 2,
}: {
  eyebrow: string;
  title: string;
  accent?: string;
  level?: 1 | 2;
}) {
  const Tag = level === 1 ? "h1" : "h2";
  return (
    <>
      <small>{eyebrow}</small>
      <Tag>
        {title}
        {accent ? (
          <>
            {" "}
            <em className="italic">{accent}</em>
          </>
        ) : null}
      </Tag>
    </>
  );
}
