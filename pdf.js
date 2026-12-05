// Minimal text-only PDF writer (no libraries, works offline).
function makePDF(title, sections) {
  const clean = s => s.replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, '"').replace(/[\u2013\u2014]/g, "-")
    .replace(/\u2022/g, "-").replace(/[^\x20-\x7E]/g, "?").replace(/([\\()])/g, "\\$1");
  const wrap = (t, n) => { const out = []; let line = ""; t.split(/\s+/).forEach(w => { if ((line + " " + w).trim().length > n) { out.push(line); line = w; } else line = (line + " " + w).trim(); }); if (line) out.push(line); return out; };

  const lines = [{ t: title, f: 2, s: 18, gap: 8 }];
  sections.forEach(sec => {
    lines.push({ t: sec.h, f: 2, s: 14, gap: 10 });
    sec.items.forEach(it => wrap(it, 88).forEach((l, i) => lines.push({ t: l, f: 1, s: 11, indent: i ? 14 : 0 })));
    lines.push({ t: "", f: 1, s: 11 });
  });

  const pages = []; let cur = [], y = 790;
  lines.forEach(l => {
    y -= (l.gap || 0) + 15;
    if (y < 50) { pages.push(cur); cur = []; y = 790 - 15; }
    if (l.t) cur.push(`BT /F${l.f} ${l.s} Tf ${50 + (l.indent || 0)} ${y} Td (${clean(l.t)}) Tj ET`);
  });
  pages.push(cur);

  const objs = [];
  objs[1] = "<< /Type /Catalog /Pages 2 0 R >>";
  objs[3] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>";
  objs[4] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>";
  const kids = [];
  pages.forEach((p, i) => {
    const pn = 5 + i * 2, cn = pn + 1, stream = p.join("\n");
    kids.push(`${pn} 0 R`);
    objs[pn] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${cn} 0 R >>`;
    objs[cn] = `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`;
  });
  objs[2] = `<< /Type /Pages /Kids [${kids.join(" ")}] /Count ${pages.length} >>`;

  let pdf = "%PDF-1.4\n"; const off = [];
  for (let i = 1; i < objs.length; i++) { off[i] = pdf.length; pdf += `${i} 0 obj\n${objs[i]}\nendobj\n`; }
  const xref = pdf.length;
  pdf += `xref\n0 ${objs.length}\n0000000000 65535 f \n`;
  for (let i = 1; i < objs.length; i++) pdf += String(off[i]).padStart(10, "0") + " 00000 n \n";
  pdf += `trailer\n<< /Size ${objs.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return new Blob([pdf], { type: "application/pdf" });
}
