// Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
// Licensed under the SCTG Development Non-Commercial License v2.0 (see LICENSE.md).
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { read, utils, type CellObject, type WorkBook } from 'xlsx'
import './xlsx.css'

/** Rows shown at most. More would freeze the page; the file can be downloaded. */
const MAX_ROWS = 2000

/** Sheet ready to be displayed. */
interface Grid {
  /** First row and column of the used area, counted from 0. */
  firstRow: number
  columns: { label: string; width?: number }[]
  /** Texts ready to display, line by line. */
  rows: string[][]
  /** True when rows were left out, which the reader must be told. */
  truncated: boolean
}

/**
 * Converts a sheet into rows of text.
 *
 * @param workbook - Parsed file.
 * @param name - Name of the sheet.
 * @returns The used area of the sheet, or `null` when it is empty.
 */
function toGrid(workbook: WorkBook, name: string): Grid | null {
  const sheet = workbook.Sheets[name]
  // The reference gives the used area. An empty sheet has none.
  if (!sheet?.['!ref']) return null
  const { s: start, e: end } = utils.decode_range(sheet['!ref'])
  // Limited here, before any conversion, since the conversion is what takes time.
  const lastRow = Math.min(end.r, start.r + MAX_ROWS - 1)
  const columnIndexes = Array.from({ length: end.c - start.c + 1 }, (_, i) => start.c + i)
  return {
    firstRow: start.r,
    truncated: lastRow < end.r,
    // The widths chosen by the author usually make the sheet readable.
    columns: columnIndexes.map((c) => ({ label: utils.encode_col(c), width: sheet['!cols']?.[c]?.wpx })),
    rows: Array.from({ length: lastRow - start.r + 1 }, (_, i) =>
      columnIndexes.map((c) => {
        const cell = sheet[utils.encode_cell({ r: start.r + i, c })] as CellObject | undefined
        // Formatted text, so that dates and units look as in the spreadsheet.
        return cell ? utils.format_cell(cell) : ''
      })
    ),
  }
}

/** Shows a spreadsheet, read only, with one tab per sheet. */
export default function XlsxViewer({ data }: { data: Uint8Array }) {
  const { t } = useTranslation()
  // Position and not name: names are only unique inside one file.
  const [active, setActive] = useState(0)

  const workbook = useMemo(() => {
    try {
      return read(data, { type: 'array' })
    } catch {
      // A damaged file must show a message, not break the whole page.
      return null
    }
  }, [data])
  // Converted one sheet at a time, when its tab is opened.
  const grid = useMemo(
    () => (workbook ? toGrid(workbook, workbook.SheetNames[active]) : null),
    [workbook, active]
  )

  if (!workbook) return <p role="alert" className="p-10 text-center font-mono text-sm">{t('viewer.error')}</p>
  return (
    <div className="flex flex-col h-full bg-white">
      <div className="flex-1 overflow-auto">
        {grid && (
          <table className="xlsx-sheet">
            <thead>
              <tr>
                {/* Corner above the row numbers. */}
                <th />
                {grid.columns.map(({ label, width }) => <th key={label} style={{ minWidth: width }}>{label}</th>)}
              </tr>
            </thead>
            <tbody>
              {grid.rows.map((row, index) => (
                // Rows never move, so their position is a valid key.
                <tr key={index}>
                  <th>{grid.firstRow + index + 1}</th>
                  {row.map((value, column) => <td key={column} title={value}>{value}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {grid?.truncated && <p className="p-3 font-mono text-xs">{t('viewer.truncated', { count: MAX_ROWS })}</p>}
      </div>
      {/* At the bottom, as in every spreadsheet program. */}
      <div role="tablist" className="flex gap-1 p-2 border-t border-border overflow-x-auto shrink-0">
        {workbook.SheetNames.map((name, index) => (
          <button
            key={name}
            type="button"
            role="tab"
            // Read aloud by screen readers, which cannot see the green frame.
            aria-selected={index === active}
            onClick={() => setActive(index)}
            className={`px-3 py-1 text-xs font-mono whitespace-nowrap border rounded ${index === active ? 'border-green-700 text-green-700 font-bold' : 'border-transparent text-ink-600'}`}
          >
            {name}
          </button>
        ))}
      </div>
    </div>
  )
}
