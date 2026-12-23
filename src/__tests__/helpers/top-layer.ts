/**
 * jsdom knows neither popovers nor modal dialogs. This gives both the part that
 * the components rely on: `popovertarget`, the `beforetoggle` event, `open`.
 */
export function installTopLayer(): void {
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    if (!this.open) return;
    this.open = false;
    this.dispatchEvent(new Event('close'));
  };
  const toggle = (panel: HTMLElement, newState: 'open' | 'closed') => {
    const isOpen = panel.style.display === 'block';
    if (isOpen === (newState === 'open')) return;
    const event = (type: string) =>
      Object.assign(new Event(type, { cancelable: type === 'beforetoggle' }), { newState, oldState: isOpen ? 'open' : 'closed' });
    panel.dispatchEvent(event('beforetoggle'));
    panel.style.display = newState === 'open' ? 'block' : 'none';
    panel.dispatchEvent(event('toggle'));
  };
  HTMLElement.prototype.showPopover = function () {
    toggle(this, 'open');
  };
  HTMLElement.prototype.hidePopover = function () {
    toggle(this, 'closed');
  };
  document.addEventListener('click', (event) => {
    const button = (event.target as Element).closest?.('[popovertarget]');
    const panel = button && document.getElementById(button.getAttribute('popovertarget')!);
    if (panel) toggle(panel, panel.style.display === 'block' ? 'closed' : 'open');
  });
}
