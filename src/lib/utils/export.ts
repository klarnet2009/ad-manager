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
  // A leading apostrophe stops spreadsheets from running directory text as a formula.
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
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

interface PDFTableOptions {
  title: string;
  subtitle?: string;
  columns: { key: string; header: string; width?: string }[];
  data: any[];
  transformValue?: (key: string, value: any, row: any) => string;
}

/**
 * Export data to PDF using HTML table and print dialog
 */
export function exportToPDF(options: PDFTableOptions): void {
  const { title, subtitle, columns, data, transformValue } = options;

  const tableRows = data.map(row => {
    return `<tr>${columns.map(col => {
      let value = row[col.key];
      if (transformValue) {
        value = transformValue(col.key, value, row);
      } else if (col.key === 'enabled' || col.key === 'success') {
        value = value ? 'Yes' : 'No';
      } else if (col.key === 'lastLogon' || col.key === 'timestamp' || col.key === 'whenCreated') {
        value = value ? new Date(value).toLocaleDateString() : '-';
      }
      return `<td style="padding: 8px; border: 1px solid #ddd;">${value ?? '-'}</td>`;
    }).join('')}</tr>`;
  }).join('');

  const tableHeaders = columns.map(col => 
    `<th style="padding: 8px; border: 1px solid #ddd; background-color: #f5f5f5; text-align: left; font-weight: bold;">${col.header}</th>`
  ).join('');

  const html = `
    <!DOCTYPE html>
    <html>
    <head>
      <title>${title}</title>
      <style>
        body { font-family: system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; padding: 20px; }
        h1 { color: #333; margin-bottom: 5px; }
        .subtitle { color: #666; margin-bottom: 20px; }
        table { width: 100%; border-collapse: collapse; margin-top: 10px; }
        th { background-color: #f5f5f5; }
        tr:nth-child(even) { background-color: #fafafa; }
        @media print { body { padding: 0; } }
      </style>
    </head>
    <body>
      <h1>${title}</h1>
      ${subtitle ? `<p class="subtitle">${subtitle}</p>` : ''}
      <p style="color: #666; font-size: 12px;">Generated: ${new Date().toLocaleString()}</p>
      <table>
        <thead>
          <tr>${tableHeaders}</tr>
        </thead>
        <tbody>
          ${tableRows}
        </tbody>
      </table>
    </body>
    </html>
  `;

  const printWindow = window.open('', '_blank');
  if (printWindow) {
    printWindow.document.write(html);
    printWindow.document.close();
    printWindow.focus();
    setTimeout(() => {
      printWindow.print();
    }, 250);
  }
}

/**
 * Export report to PDF with custom formatting
 */
export interface ReportSection {
  title: string;
  content: string | { type: 'table'; columns: ExportColumn[]; data: any[] };
}

export function exportReportToPDF(
  title: string,
  sections: ReportSection[],
  options?: { author?: string; subject?: string }
): void {
  let html = `
    <!DOCTYPE html>
    <html>
    <head>
      <title>${title}</title>
      <style>
        body { font-family: system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; padding: 40px; max-width: 800px; margin: 0 auto; }
        h1 { color: #333; border-bottom: 2px solid #333; padding-bottom: 10px; }
        h2 { color: #555; margin-top: 30px; }
        p { line-height: 1.6; }
        table { width: 100%; border-collapse: collapse; margin: 15px 0; }
        th { background-color: #f5f5f5; padding: 10px; border: 1px solid #ddd; text-align: left; }
        td { padding: 8px; border: 1px solid #ddd; }
        .meta { color: #888; font-size: 12px; margin-top: 40px; }
        @media print { body { padding: 20px; } }
      </style>
    </head>
    <body>
      <h1>${title}</h1>
  `;

  for (const section of sections) {
    html += `<h2>${section.title}</h2>`;
    
    if (typeof section.content === 'string') {
      html += `<p>${section.content}</p>`;
    } else if (section.content.type === 'table') {
      const { columns, data } = section.content;
      const headers = columns.map(c => `<th>${c.header}</th>`).join('');
      const rows = data.map(row => {
        const cells = columns.map(col => {
          let value = row[col.key];
          if (col.transform) value = col.transform(value, row);
          return `<td>${value ?? '-'}</td>`;
        }).join('');
        return `<tr>${cells}</tr>`;
      }).join('');
      
      html += `
        <table>
          <thead><tr>${headers}</tr></thead>
          <tbody>${rows}</tbody>
        </table>
      `;
    }
  }

  html += `
      <div class="meta">
        <p>Generated: ${new Date().toLocaleString()}</p>
        ${options?.author ? `<p>Author: ${options.author}</p>` : ''}
        ${options?.subject ? `<p>Subject: ${options.subject}</p>` : ''}
      </div>
    </body>
    </html>
  `;

  const printWindow = window.open('', '_blank');
  if (printWindow) {
    printWindow.document.write(html);
    printWindow.document.close();
    printWindow.focus();
    setTimeout(() => {
      printWindow.print();
    }, 250);
  }
}
