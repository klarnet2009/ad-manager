/**
 * Export Utilities
 * Handles CSV/Excel export for users, groups, and audit logs
 */

import { toAdTimeIso } from './ad-time';

export interface ExportColumn {
  key: string;
  header: string;
  transform?: (value: any, row: any) => string;
}

export interface ExportOptions {
  filename: string;
  columns: ExportColumn[];
  data: any[];
}

/**
 * Escape CSV field value
 */
export function escapeCSV(value: string): string {
  // A leading apostrophe stops spreadsheets from running directory text as a formula. Many
  // regional settings split a line on `;`, so a cell can also start inside the value.
  const safe = value.replace(/(?<=^|[;\t\r\n])(?=[ "]*[=+\-@\t\r])/g, "'");
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/**
 * Convert data to CSV string
 */
export function toCSV(options: ExportOptions): string {
  const { columns, data } = options;

  const headers = columns.map(col => escapeCSV(col.header)).join(',');

  const rows = data.map(row => {
    return columns.map(col => {
      let value = row[col.key];
      if (col.transform) {
        value = col.transform(value, row);
      }
      return escapeCSV(String(value ?? ''));
    }).join(',');
  });

  return [headers, ...rows].join('\n');
}

/**
 * Download CSV file
 */
export function downloadCSV(csv: string, filename: string): void {
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const link = document.createElement('a');
  const url = URL.createObjectURL(blob);

  link.setAttribute('href', url);
  link.setAttribute('download', filename.endsWith('.csv') ? filename : `${filename}.csv`);
  link.style.visibility = 'hidden';

  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);

  URL.revokeObjectURL(url);
}

/**
 * Export data to CSV file
 */
export function exportToCSV(options: ExportOptions): void {
  const csv = toCSV(options);
  downloadCSV(csv, options.filename);
}

interface ExcelCell {
  value: string | number | boolean | Date;
  style?: {
    bold?: boolean;
    color?: string;
    backgroundColor?: string;
    align?: 'left' | 'center' | 'right';
  };
}

interface ExcelRow {
  cells: ExcelCell[];
}

interface ExcelSheet {
  name: string;
  rows: ExcelRow[];
}

/**
 * Convert data to Simple Excel XML format (works in Excel 2007+)
 */
function toExcelXML(sheets: ExcelSheet[]): string {
  let xml = '<?xml version="1.0" encoding="UTF-8"?>\n';
  xml += '<?mso-application progid="Excel.Sheet"?>\n';
  xml += '<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"\n';
  xml += ' xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">\n';
  xml += '<OfficeDocumentSettings xmlns="urn:schemas-microsoft-com:office:officeDocument">\n';
  xml += '<AllowPNG/>\n';
  xml += '</OfficeDocumentSettings>\n';
  xml += '<Workbook xmlns="urn:schemas-microsoft-com:office:excel">\n';
  xml += '<Styles>\n';
  xml += '<Style ss:ID="Header">\n';
  xml += '<Font ss:Bold="1"/>\n';
  xml += '<Interior ss:Color="#E0E0E0" ss:Pattern="Solid"/>\n';
  xml += '</Style>\n';
  xml += '</Styles>\n';

  for (const sheet of sheets) {
    xml += `<Worksheet ss:Name="${sheet.name}">\n`;
    xml += '<Table>\n';

    for (const row of sheet.rows) {
      xml += '<Row>\n';
      for (const cell of row.cells) {
        const value = cell.value;
        let cellValue = '';
        let cellType = '';

        if (typeof value === 'number') {
          cellType = 'Number';
          cellValue = String(value);
        } else if (typeof value === 'boolean') {
          cellType = 'Boolean';
          cellValue = value ? '1' : '0';
        } else if (value instanceof Date) {
          cellType = 'DateTime';
          cellValue = value.toISOString();
        } else {
          cellValue = String(value ?? '');
        }

        const styleId = cell.style?.bold ? ' ss:StyleID="Header"' : '';
        xml += `<Cell${styleId}><Data ss:Type="${cellType || 'String'}">${escapeXML(cellValue)}</Data></Cell>\n`;
      }
      xml += '</Row>\n';
    }

    xml += '</Table>\n';
    xml += '</Worksheet>\n';
  }

  xml += '</Workbook>\n';
  return xml;
}

function escapeXML(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/**
 * Download Excel file
 */
export function downloadExcel(excel: string, filename: string): void {
  const blob = new Blob([excel], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet;charset=utf-8;' });
  const link = document.createElement('a');
  const url = URL.createObjectURL(blob);

  link.setAttribute('href', url);
  link.setAttribute('download', filename.endsWith('.xlsx') ? filename : `${filename}.xlsx`);
  link.style.visibility = 'hidden';

  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);

  URL.revokeObjectURL(url);
}

/**
 * Export data to Excel file
 */
export function exportToExcel(options: ExportOptions): void {
  const { columns, data, filename } = options;

  const sheet: ExcelSheet = {
    name: 'Data',
    rows: [
      {
        cells: columns.map(col => ({
          value: col.header,
          style: { bold: true, backgroundColor: '#E0E0E0' },
        })),
      },
      ...data.map(row => ({
        cells: columns.map(col => {
          let value: any = row[col.key];
          if (col.transform) {
            value = col.transform(value, row);
          }
          return { value: String(value ?? '') };
        }),
      })),
    ],
  };

  const excel = toExcelXML([sheet]);
  downloadExcel(excel, filename);
}

/**
 * User export columns
 */
export const userExportColumns: ExportColumn[] = [
  { key: 'displayName', header: 'Display Name' },
  { key: 'samAccountName', header: 'Username' },
  { key: 'mail', header: 'Email' },
  { key: 'givenName', header: 'First Name' },
  { key: 'sn', header: 'Last Name' },
  { key: 'department', header: 'Department' },
  { key: 'title', header: 'Title' },
  { key: 'company', header: 'Company' },
  { key: 'telephoneNumber', header: 'Phone' },
  { key: 'mobile', header: 'Mobile' },
  { key: 'enabled', header: 'Enabled', transform: (v) => v ? 'Yes' : 'No' },
  { key: 'lastLogon', header: 'Last Logon', transform: (v) => toAdTimeIso(v) || 'Never' },
  { key: 'whenCreated', header: 'Created', transform: toAdTimeIso },
  { key: 'memberOf', header: 'Groups', transform: (v) => Array.isArray(v) ? v.join('; ') : '' },
];

/**
 * Group export columns
 */
export const groupExportColumns: ExportColumn[] = [
  { key: 'name', header: 'Group Name' },
  { key: 'description', header: 'Description' },
  { key: 'groupType', header: 'Type' },
  { key: 'groupScope', header: 'Scope' },
  { key: 'mail', header: 'Email' },
  { key: 'managedBy', header: 'Managed By' },
  { key: 'members', header: 'Member Count', transform: (v, row) => `${Array.isArray(v) ? v.length : 0}${row.membersArePartial ? '+' : ''}` },
  { key: 'whenCreated', header: 'Created', transform: toAdTimeIso },
  { key: 'whenChanged', header: 'Modified', transform: toAdTimeIso },
];

/**
 * Audit log export columns
 */
export const auditExportColumns: ExportColumn[] = [
  { key: 'timestamp', header: 'Timestamp', transform: toAdTimeIso },
  { key: 'action', header: 'Action' },
  { key: 'objectType', header: 'Object Type' },
  { key: 'objectName', header: 'Object Name' },
  { key: 'performedBy', header: 'Performed By' },
  { key: 'performedByDn', header: 'Performed By DN' },
  { key: 'severity', header: 'Severity' },
  { key: 'success', header: 'Success', transform: (v) => v ? 'Yes' : 'No' },
  { key: 'details', header: 'Details' },
  { key: 'ipAddress', header: 'IP Address' },
];

/**
 * Generate filename with timestamp
 */
export function generateFilename(prefix: string): string {
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  return `${prefix}_${timestamp}`;
}
