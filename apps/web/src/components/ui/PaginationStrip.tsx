"use client";

export function PaginationStrip({
  total,
  offset,
  pageSize,
  onPage,
}: {
  total: number;
  offset: number;
  pageSize: number;
  onPage: (nextOffset: number) => void;
}) {
  if (total <= pageSize) return null;
  const pageCount = Math.ceil(total / pageSize);
  const currentPage = Math.floor(offset / pageSize) + 1;
  const from = offset + 1;
  const to = Math.min(total, offset + pageSize);

  return (
    <div className="page-strip">
      <span>
        Showing {from}–{to} of {total}
      </span>
      <nav aria-label="Pagination">
        <button
          type="button"
          disabled={currentPage <= 1}
          onClick={() => onPage(Math.max(0, offset - pageSize))}
        >
          ←
        </button>
        <div>
          {Array.from({ length: Math.min(pageCount, 7) }, (_, i) => i + 1).map(
            (n) => (
              <button
                key={n}
                type="button"
                aria-current={n === currentPage ? "page" : undefined}
                onClick={() => onPage((n - 1) * pageSize)}
              >
                {n}
              </button>
            ),
          )}
        </div>
        <button
          type="button"
          disabled={currentPage >= pageCount}
          onClick={() => onPage(offset + pageSize)}
        >
          →
        </button>
      </nav>
    </div>
  );
}
