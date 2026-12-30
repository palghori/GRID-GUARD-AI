/**
 * Zero-dependency pure TypeScript PDF 1.4 generator for incident and work-order reports.
 * Generates valid, standards-compliant PDF binaries with proper xref byte offsets,
 * Helvetica typography, word wrapping, and automatic multi-page flow.
 */

export interface PdfSection {
  heading: string;
  lines: string[];
}

function sanitizePdfText(input: string): string {
  return String(input ?? '')
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

function wrapText(text: string, maxChars = 88): string[] {
  const cleaned = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (!cleaned) return [''];
  const words = cleaned.split(' ');
  const out: string[] = [];
  let line = '';
  for (const w of words) {
    if ((line ? `${line} ${w}` : w).length <= maxChars) {
      line = line ? `${line} ${w}` : w;
    } else {
      if (line) out.push(line);
      line = w.length > maxChars ? w.slice(0, maxChars) : w;
    }
  }
  if (line) out.push(line);
  return out;
}

export function buildPdfReport(params: {
  title: string;
  subtitle: string;
  generatedAt?: string;
  sections: PdfSection[];
}): Buffer {
  const PAGE_W = 595; // A4 width pt
  const PAGE_H = 842; // A4 height pt
  const MARGIN_X = 48;
  const BOTTOM_Y = 52;

  type DrawItem = { text: string; size: number; bold?: boolean; y: number };
  const pages: DrawItem[][] = [];
  let current: DrawItem[] = [];
  let y = PAGE_H - 54;

  const pushPage = () => {
    pages.push(current);
    current = [];
    y = PAGE_H - 54;
  };

  const ensureSpace = (needed: number) => {
    if (y - needed < BOTTOM_Y) pushPage();
  };

  // Document header
  current.push({ text: 'GRIDGUARD AI  |  OPERATIONS & INCIDENT REPORT', size: 8, bold: true, y });
  y -= 20;
  for (const line of wrapText(params.title, 62)) {
    current.push({ text: line, size: 16, bold: true, y });
    y -= 20;
  }
  for (const line of wrapText(params.subtitle, 92)) {
    current.push({ text: line, size: 9, y });
    y -= 13;
  }
  current.push({
    text: `Generated: ${params.generatedAt || new Date().toISOString()}`,
    size: 8,
    y,
  });
  y -= 20;

  for (const section of params.sections) {
    ensureSpace(34);
    current.push({ text: section.heading.toUpperCase(), size: 10, bold: true, y });
    y -= 15;
    for (const rawLine of section.lines) {
      for (const wrapped of wrapText(rawLine, 92)) {
        ensureSpace(14);
        current.push({ text: wrapped, size: 9, y });
        y -= 13;
      }
    }
    y -= 10;
  }
  pages.push(current);

  // Assemble PDF objects
  const objects: string[] = [];
  const addObject = (body: string): number => {
    objects.push(body);
    return objects.length;
  };

  const fontRegularId = addObject('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  const fontBoldId = addObject('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>');
  const pagesId = addObject(''); // placeholder for /Pages root
  const pageIds: number[] = [];

  pages.forEach((items, idx) => {
    const streamLines = [
      '0.12 0.12 0.12 rg',
      ...items.map(
        (it) =>
          `BT /${it.bold ? 'F2' : 'F1'} ${it.size} Tf 1 0 0 1 ${MARGIN_X} ${it.y} Tm (${sanitizePdfText(it.text)}) Tj ET`
      ),
      `BT /F1 8 Tf 1 0 0 1 ${MARGIN_X} 28 Tm (Page ${idx + 1} of ${pages.length}  -  GridGuard AI Audit Record) Tj ET`,
    ];
    const stream = streamLines.join('\n');
    const contentId = addObject(
      `<< /Length ${Buffer.byteLength(stream, 'utf8')} >>\nstream\n${stream}\nendstream`
    );
    const pageId = addObject(
      `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] /Resources << /Font << /F1 ${fontRegularId} 0 R /F2 ${fontBoldId} 0 R >> >> /Contents ${contentId} 0 R >>`
    );
    pageIds.push(pageId);
  });

  objects[pagesId - 1] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`;
  const catalogId = addObject(`<< /Type /Catalog /Pages ${pagesId} 0 R >>`);

  // Serialize with exact byte-offset xref table
  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];
  objects.forEach((body, idx) => {
    offsets.push(Buffer.byteLength(pdf, 'utf8'));
    pdf += `${idx + 1} 0 obj\n${body}\nendobj\n`;
  });

  const xrefOffset = Buffer.byteLength(pdf, 'utf8');
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += '0000000000 65535 f \n';
  for (let i = 1; i <= objects.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;

  return Buffer.from(pdf, 'utf8');
}
