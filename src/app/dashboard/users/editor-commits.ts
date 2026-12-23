/**
 * Commit-model helpers for the user editor.
 * Account Reset and live clone must not leave two writers on the same sheet.
 */

export function beginAccountReset(closeEditor: () => void, openReset: () => void): void {
  closeEditor();
  openReset();
}
