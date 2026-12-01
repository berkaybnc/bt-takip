import * as XLSX from "xlsx";

/**
 * Generates and downloads a real Microsoft Excel (.xlsx) workbook with
 * properly separated columns, auto-sized column widths, and header AutoFilter.
 */
export function downloadExcelTable(
  filename: string,
  sheetName: string,
  headers: string[],
  rows: (string | number | null | undefined)[][]
): void {
  const safeFile = filename.toLowerCase().endsWith(".xlsx")
    ? filename
    : `${filename.replace(/\.(csv|xls)$/i, "")}.xlsx`;

  const aoa: (string | number)[][] = [
    headers.map((h) => String(h ?? "")),
    ...rows.map((row) => row.map((cell) => (cell === null || cell === undefined ? "" : cell)))
  ];

  const ws = XLSX.utils.aoa_to_sheet(aoa);

  // Auto-fit column widths based on max text length in each column
  ws["!cols"] = headers.map((header, colIdx) => {
    let maxLen = String(header ?? "").length;
    for (const r of rows) {
      const len = String(r[colIdx] ?? "").length;
      if (len > maxLen) maxLen = len;
    }
    return { wch: Math.min(50, Math.max(12, maxLen + 4)) };
  });

  // Enable Excel AutoFilter across the full header row
  if (headers.length > 0) {
    const lastCol = XLSX.utils.encode_col(headers.length - 1);
    const lastRow = Math.max(1, aoa.length);
    ws["!autofilter"] = { ref: `A1:${lastCol}${lastRow}` };
  }

  const wb = XLSX.utils.book_new();
  const safeSheet = (sheetName || "Rapor").replace(/[\\/*?:[\]]/g, " ").trim().slice(0, 31) || "Rapor";
  XLSX.utils.book_append_sheet(wb, ws, safeSheet);

  XLSX.writeFile(wb, safeFile, { bookType: "xlsx" });
}
