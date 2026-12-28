export type PaperRow = { cells: string[]; note?: boolean };
export type PaperPage = { rows: PaperRow[]; final?: boolean; remark?: string };

const height = (element: Element) => element.getBoundingClientRect().height;
const noSpace = '当前纸型无法容纳单头、表头或签收区，请增大纸张高度或调小字号、行高及边距。';

// Only oversized rows need extra layouts. Measure each cell at its original width,
// consuming short fields (including amounts) just once, on the first fragment.
function splitRow(row: HTMLTableRowElement, full: PaperRow, space: number) {
  const probe = row.cloneNode(true) as HTMLTableRowElement;
  row.after(probe);
  const wrappers = Array.from(probe.cells, cell => cell.lastElementChild!);
  const remaining = full.cells.map(text => Array.from(text));
  const pieces: {row: PaperRow; size: number}[] = [];
  try {
    while (remaining.some(chars => chars.length)) {
      for (const cell of wrappers) cell.textContent = '';
      const cells = remaining.map((chars, index) => {
        const target = wrappers[index]!;
        let low = 0;
        let high = chars.length;
        while (low < high) {
          const mid = Math.ceil((low + high) / 2);
          target.textContent = chars.slice(0, mid).join('');
          if (height(probe) <= space) low = mid;
          else high = mid - 1;
        }
        if (!low && chars.length) throw new Error(noSpace);
        const text = chars.splice(0, low).join('');
        target.textContent = text;
        return text;
      });
      pieces.push({ row: { ...full, cells }, size: height(probe) });
    }
    if (!pieces.length) throw new Error(noSpace);
    return pieces;
  } finally {
    probe.remove();
  }
}

// The probe uses the same markup and physical dimensions as the final sheets.
// Rects retain fractional pixels. Allow two pixels for printer rounding at the page edge.
export function paginatePaper(probe: Element, rows: PaperRow[], remark?: string): PaperPage[] {
  const table = probe.querySelector('table')!;
  const bodyRows = Array.from(table.tBodies[0]!.rows);
  const note = table.querySelector<HTMLTableRowElement>('.paper-note');
  const content = probe.querySelector('.paper-content')!;
  const available = height(probe.querySelector('.paper-area')!) - 2;
  const bodyHeight = bodyRows.reduce((sum, row) => sum + height(row), 0);
  const footHeight = height(table.tFoot!) + height(probe.querySelector('.paper-signatures')!);
  const capacity = available - (height(content) - bodyHeight - footHeight);
  const closingSpace = capacity - (footHeight - (note ? height(note) : 0));
  if (capacity <= 0 || closingSpace < 0) throw new Error(noSpace);

  const parts = bodyRows.flatMap((element, index) => {
    const row = rows[index]!;
    const size = height(element);
    return size <= capacity ? [{ row, size }] : splitRow(element, row, capacity);
  });
  let closing = footHeight;
  if (note && closing > capacity) {
    // A note longer than an entire sheet continues before the final total.
    const notes = splitRow(note, { cells: [remark ?? ''], note: true }, closingSpace);
    const last = notes.pop()!;
    parts.push(...notes);
    remark = last.row.cells[0];
    closing = footHeight - height(note) + last.size;
  }

  const pages: PaperPage[] = [];
  let current: PaperRow[] = [];
  let used = 0;
  for (const { row, size } of parts) {
    if (used + size > capacity) {
      pages.push({ rows: current });
      current = [];
      used = 0;
    }
    current.push(row);
    used += size;
  }
  // Keep the final product with its total when both can fit on the fresh page.
  if (used + closing > capacity) {
    const bringLast = current.length > 1 && parts.at(-1)!.size + closing <= capacity;
    const tail = bringLast ? current.splice(-1) : [];
    pages.push({ rows: current });
    current = tail;
  }
  pages.push({ rows: current, final: true, remark });
  return pages;
}
