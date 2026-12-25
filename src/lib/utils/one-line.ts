const oneLine = (text: string) => text.replace(/\s*\n\s*/g, ' ');

/**
 * The text of a field whose value AD keeps on one line: a line break that was typed or pasted becomes a space.
 * Call it in `onChange`. It cleans the field itself, because React moves the caret to the end when it writes another text.
 */
export function keepOnOneLine(field: HTMLTextAreaElement): string {
  const text = oneLine(field.value);
  if (text !== field.value) {
    const caret = oneLine(field.value.slice(0, field.selectionEnd)).length;
    field.value = text;
    field.setSelectionRange(caret, caret);
  }
  return text;
}
