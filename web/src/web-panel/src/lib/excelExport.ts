import ExcelJS from "exceljs";

export interface ExcelColumnDropdown {
  /** 0-based column index matching the `headers` array */
  colIndex: number;
  /** Preset dropdown options shown in Excel & Google Sheets */
  options: string[];
}

export interface ExcelSheetDefinition {
  name: string;
  headers: string[];
  rows: (string | number | null | undefined)[][];
  dropdowns?: ExcelColumnDropdown[];
}

function colIndexToLetter(zeroBasedIdx: number): string {
  let n = zeroBasedIdx + 1;
  let letters = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    letters = String.fromCharCode(65 + rem) + letters;
    n = Math.floor((n - 1) / 26);
  }
  return letters;
}

/**
 * Generates and downloads a real Microsoft Excel (.xlsx) workbook using ExcelJS
 * with multiple sheets, styled frozen headers, AutoFilter, auto-fit column widths,
 * and native Excel / Google Sheets Data Validation dropdowns.
 */
export async function downloadMultiSheetExcel(
  filename: string,
  sheets: ExcelSheetDefinition[]
): Promise<void> {
  const safeFile = filename.toLowerCase().endsWith(".xlsx")
    ? filename
    : `${filename.replace(/\.(csv|xls)$/i, "")}.xlsx`;

  const wb = new ExcelJS.Workbook();
  wb.creator = "BT Takip — Medicom Bilisim";
  wb.created = new Date();

  const usedNames = new Set<string>();
  const hasAnyDropdown = sheets.some((s) => s.dropdowns && s.dropdowns.length > 0);
  const listsSheet = hasAnyDropdown ? wb.addWorksheet("_Listeler", { state: "hidden" }) : null;
  let nextListCol = 0;

  for (const s of sheets) {
    let safeSheet = (s.name || "Sayfa").replace(/[\\/*?:[\]]/g, " ").trim().slice(0, 31) || "Sayfa";
    let suffix = 2;
    while (usedNames.has(safeSheet.toLowerCase())) {
      safeSheet = `${safeSheet.slice(0, 27)} (${suffix++})`;
    }
    usedNames.add(safeSheet.toLowerCase());

    const ws = wb.addWorksheet(safeSheet, {
      views: [{ state: "frozen", ySplit: 1 }]
    });

    // Header row
    const headerRow = ws.addRow(s.headers.map((h) => String(h ?? "")));
    headerRow.height = 24;
    headerRow.eachCell((cell) => {
      cell.font = { bold: true, color: { argb: "FFFFFFFF" }, size: 11 };
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1E293B" } };
      cell.alignment = { vertical: "middle", horizontal: "left" };
      cell.border = {
        bottom: { style: "thin", color: { argb: "FF475569" } }
      };
    });

    // Data rows
    for (const r of s.rows) {
      const dataRow = ws.addRow(r.map((cell) => (cell === null || cell === undefined ? "" : cell)));
      dataRow.eachCell((cell) => {
        cell.alignment = { vertical: "middle", horizontal: "left" };
      });
    }

    // Auto-fit column widths
    s.headers.forEach((header, colIdx) => {
      let maxLen = String(header ?? "").length;
      for (const r of s.rows) {
        const len = String(r[colIdx] ?? "").length;
        if (len > maxLen) maxLen = len;
      }
      ws.getColumn(colIdx + 1).width = Math.min(54, Math.max(13, maxLen + 4));
    });

    // Enable Excel AutoFilter across header row
    if (s.headers.length > 0) {
      const lastCol = colIndexToLetter(s.headers.length - 1);
      const lastRow = Math.max(1, s.rows.length + 1);
      ws.autoFilter = `A1:${lastCol}${lastRow}`;
    }

    // Attach native Data Validation dropdowns via hidden _Listeler sheet (no 255-char limit, full Excel + Google Sheets support)
    if (listsSheet && s.dropdowns && s.dropdowns.length > 0) {
      const applyUntilRow = Math.max(s.rows.length + 50, 100);
      for (const dd of s.dropdowns) {
        if (!dd.options || dd.options.length === 0) continue;
        const listColLetter = colIndexToLetter(nextListCol);
        listsSheet.getCell(`${listColLetter}1`).value = `${safeSheet}_${dd.colIndex}`;
        dd.options.forEach((opt, i) => {
          listsSheet.getCell(`${listColLetter}${i + 2}`).value = opt;
        });

        const formulaRef = `=_Listeler!$${listColLetter}$2:$${listColLetter}$${dd.options.length + 1}`;
        const targetColLetter = colIndexToLetter(dd.colIndex);
        for (let rowNum = 2; rowNum <= applyUntilRow; rowNum++) {
          ws.getCell(`${targetColLetter}${rowNum}`).dataValidation = {
            type: "list",
            allowBlank: true,
            showErrorMessage: false,
            formulae: [formulaRef]
          };
        }
        nextListCol++;
      }
    }
  }

  const buffer = await wb.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = safeFile;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

/**
 * Generates and downloads a single-sheet Excel (.xlsx) workbook.
 */
export function downloadExcelTable(
  filename: string,
  sheetName: string,
  headers: string[],
  rows: (string | number | null | undefined)[][]
): void {
  void downloadMultiSheetExcel(filename, [{ name: sheetName, headers, rows }]);
}
