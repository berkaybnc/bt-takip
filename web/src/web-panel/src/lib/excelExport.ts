import * as XLSX from "xlsx";

export interface ExcelSheetDefinition {
  name: string;
  headers: string[];
  rows: (string | number | null | undefined)[][];
}

/**
 * Generates and downloads a real Microsoft Excel (.xlsx) workbook with
 * multiple sheets, auto-sized column widths, and header AutoFilter on every sheet.
 */
export function downloadMultiSheetExcel(
  filename: string,
  sheets: ExcelSheetDefinition[]
): void {
  const safeFile = filename.toLowerCase().endsWith(".xlsx")
    ? filename
    : `${filename.replace(/\.(csv|xls)$/i, "")}.xlsx`;

  const wb = XLSX.utils.book_new();
  const usedNames = new Set<string>();

  for (const s of sheets) {
    const aoa: (string | number)[][] = [
      s.headers.map((h) => String(h ?? "")),
      ...s.rows.map((row) => row.map((cell) => (cell === null || cell === undefined ? "" : cell)))
    ];

    const ws = XLSX.utils.aoa_to_sheet(aoa);

    ws["!cols"] = s.headers.map((header, colIdx) => {
      let maxLen = String(header ?? "").length;
      for (const r of s.rows) {
        const len = String(r[colIdx] ?? "").length;
        if (len > maxLen) maxLen = len;
      }
      return { wch: Math.min(54, Math.max(12, maxLen + 4)) };
    });

    if (s.headers.length > 0) {
      const lastCol = XLSX.utils.encode_col(s.headers.length - 1);
      const lastRow = Math.max(1, aoa.length);
      ws["!autofilter"] = { ref: `A1:${lastCol}${lastRow}` };
    }

    let safeSheet = (s.name || "Sayfa").replace(/[\\/*?:[\]]/g, " ").trim().slice(0, 31) || "Sayfa";
    let suffix = 2;
    while (usedNames.has(safeSheet.toLowerCase())) {
      safeSheet = `${safeSheet.slice(0, 27)} (${suffix++})`;
    }
    usedNames.add(safeSheet.toLowerCase());

    XLSX.utils.book_append_sheet(wb, ws, safeSheet);
  }

  XLSX.writeFile(wb, safeFile, { bookType: "xlsx" });
}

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
  downloadMultiSheetExcel(filename, [{ name: sheetName, headers, rows }]);
}
