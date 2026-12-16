import * as XLSX from "xlsx";
import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";

const download = (blob, name) => {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};

const cell = (v) => (v === null || v === undefined ? "" : typeof v === "number" ? Math.round(v * 100) / 100 : v);
const ASCII = { "−": "-", "→": "->", "≤": "<=", "≥": ">=", "÷": "/", "×": "x", "·": "|", "—": "-", "–": "-" };
const pdfSafe = (v) => (typeof v === "string" ? v.replace(/[−→≤≥÷×·—–]/g, (c) => ASCII[c]) : v);
const deep = (x) => (Array.isArray(x) ? x.map(deep) : pdfSafe(x));

// columns: [{key,label}], context: {label: value}
export function exportData(format, { title, columns, rows, context, notes = [] }) {
  const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-");
  const base = `${title.replace(/[^a-z0-9]+/gi, "_")}_${stamp}`;
  const body = rows.map((r) => columns.map((c) => cell(r[c.key])));
  const ctx = [...Object.entries(context), ["Generated", new Date().toLocaleString("en-IN")]];

  if (format === "csv") {
    const esc = (v) => `"${String(v).replace(/"/g, '""')}"`;
    const lines = [...ctx.map(([k, v]) => `${esc(k)},${esc(v)}`), "", columns.map((c) => esc(c.label)).join(","), ...body.map((r) => r.map(esc).join(","))];
    notes.forEach((n) => lines.push(esc(n)));
    download(new Blob([lines.join("\n")], { type: "text/csv" }), `${base}.csv`);
  } else if (format === "xlsx") {
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([columns.map((c) => c.label), ...body]), "Data");
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([["Context", ""], ...ctx, [], ...notes.map((n) => [n])]), "Context & Definitions");
    XLSX.writeFile(wb, `${base}.xlsx`);
  } else {
    const doc = new jsPDF({ orientation: "landscape", unit: "pt", format: "a4" });
    doc.setFontSize(14);
    doc.text(pdfSafe(title), 32, 36);
    doc.setFontSize(8);
    doc.text(pdfSafe(ctx.map(([k, v]) => `${k}: ${v}`).join("   |   ")), 32, 52, { maxWidth: 780 });
    autoTable(doc, {
      startY: 66, head: [deep(columns.map((c) => c.label))], body: deep(body),
      styles: { fontSize: 7, cellPadding: 3 }, headStyles: { fillColor: [15, 23, 42] },
      alternateRowStyles: { fillColor: [244, 246, 250] },
    });
    if (notes.length) {
      doc.setFontSize(7);
      doc.text(deep(notes), 32, doc.lastAutoTable.finalY + 16, { maxWidth: 780 });
    }
    doc.save(`${base}.pdf`);
  }
}

export function exportSteps({ title, steps, context }) {
  const doc = new jsPDF({ unit: "pt", format: "a4" });
  doc.setFontSize(14);
  doc.text(pdfSafe(title), 36, 40);
  doc.setFontSize(8);
  doc.text(pdfSafe(Object.entries(context).map(([k, v]) => `${k}: ${v}`).join("  |  ")), 36, 56, { maxWidth: 520 });
  const body = steps.map((s) => [
    `Step ${s.step}`, s.title,
    [...(s.lines || []).map((l) => `${l[0]}: ${l[1]}`), ...(s.table || []).map((t) => `${t[0]} → ${t[1]}`), s.formula || ""].filter(Boolean).join("\n"),
  ]);
  autoTable(doc, { startY: 70, head: [["Step", "Parameter", "Working"]], body: deep(body), styles: { fontSize: 8 }, headStyles: { fillColor: [15, 23, 42] }, columnStyles: { 2: { cellWidth: 340 } } });
  doc.save(`${title.replace(/[^a-z0-9]+/gi, "_")}.pdf`);
}

/** Chart / gauge “i” popup logic → printable PDF (description, formula, parameters, steps, example). */
export function exportExplainLogic({
  title,
  description,
  expression,
  parameters = [],
  steps = [],
  example,
  context = {},
  eyebrow = "How this gauge works",
}) {
  const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-");
  const doc = new jsPDF({ unit: "pt", format: "a4" });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const margin = 36;
  const maxW = pageW - margin * 2;
  let y = 40;

  const ensureSpace = (need = 48) => {
    if (y + need <= pageH - margin) return;
    doc.addPage();
    y = margin;
  };

  const writeWrapped = (text, { size = 9, style = "normal", color = [30, 41, 59], gap = 4 } = {}) => {
    if (text == null || text === "") return;
    doc.setFont("helvetica", style);
    doc.setFontSize(size);
    doc.setTextColor(...color);
    const lines = doc.splitTextToSize(pdfSafe(String(text)), maxW);
    ensureSpace(lines.length * (size + 2) + gap);
    doc.text(lines, margin, y);
    y += lines.length * (size + 2) + gap;
  };

  writeWrapped(eyebrow, { size: 8, style: "bold", color: [15, 118, 110], gap: 2 });
  writeWrapped(title || "Score logic", { size: 16, style: "bold", color: [15, 23, 42], gap: 6 });

  const ctxLine = [
    ...Object.entries(context || {}).map(([k, v]) => `${k}: ${v == null || v === "" ? "—" : v}`),
    `Generated: ${new Date().toLocaleString("en-IN")}`,
  ].join("  |  ");
  writeWrapped(ctxLine, { size: 8, color: [100, 116, 139], gap: 10 });

  if (description) {
    writeWrapped("Overview", { size: 10, style: "bold", color: [15, 23, 42], gap: 3 });
    writeWrapped(description, { size: 9, gap: 10 });
  }

  if (expression) {
    writeWrapped("Calculation", { size: 10, style: "bold", color: [15, 23, 42], gap: 3 });
    ensureSpace(56);
    const exprLines = doc.splitTextToSize(pdfSafe(String(expression)), maxW - 16);
    const boxH = exprLines.length * 11 + 16;
    doc.setFillColor(15, 23, 42);
    doc.roundedRect(margin, y - 8, maxW, boxH, 2, 2, "F");
    doc.setTextColor(153, 246, 228);
    doc.setFont("courier", "normal");
    doc.setFontSize(8);
    doc.text(exprLines, margin + 8, y + 4);
    y += boxH + 8;
    doc.setFont("helvetica", "normal");
  }

  if (Array.isArray(parameters) && parameters.length) {
    writeWrapped("Parameters & logic", { size: 10, style: "bold", color: [15, 23, 42], gap: 4 });
    const body = parameters.map((p, i) => [
      String(i + 1),
      p.name || "",
      [p.logic, p.formula ? `Formula:\n${p.formula}` : ""].filter(Boolean).join("\n\n"),
    ]);
    ensureSpace(80);
    autoTable(doc, {
      startY: y,
      head: [["#", "Parameter", "Logic / formula"]],
      body: deep(body),
      margin: { left: margin, right: margin },
      styles: { fontSize: 8, cellPadding: 4, valign: "top", overflow: "linebreak" },
      headStyles: { fillColor: [15, 23, 42], textColor: 255 },
      columnStyles: {
        0: { cellWidth: 22 },
        1: { cellWidth: 120, fontStyle: "bold" },
        2: { cellWidth: maxW - 142 },
      },
      alternateRowStyles: { fillColor: [248, 250, 252] },
    });
    y = (doc.lastAutoTable?.finalY || y) + 12;
  }

  if (Array.isArray(steps) && steps.length) {
    writeWrapped("Calculation steps", { size: 10, style: "bold", color: [15, 23, 42], gap: 3 });
    steps.forEach((step, i) => {
      writeWrapped(`${i + 1}. ${typeof step === "string" ? step : (step?.title || step)}`, {
        size: 9,
        gap: 3,
      });
    });
    y += 6;
  }

  if (example) {
    ensureSpace(40);
    writeWrapped("Example / live working", { size: 10, style: "bold", color: [15, 23, 42], gap: 3 });
    writeWrapped(example, { size: 9, gap: 4 });
  }

  doc.save(`${String(title || "score_logic").replace(/[^a-z0-9]+/gi, "_")}_${stamp}.pdf`);
}
