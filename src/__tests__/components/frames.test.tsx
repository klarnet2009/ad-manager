import { useState } from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import DirectoryPicker, { type PickedEntry } from '@/components/directory/DirectoryPicker';
import MembershipItem from '@/components/directory/MembershipItem';
import { mayGoToSignIn } from '@/components/layout/leave';
import FilterButton from '@/components/ui/FilterButton';
import FormDialog from '@/components/ui/FormDialog';
import InlineField, { InlineText } from '@/components/ui/InlineField';
import Inspector from '@/components/ui/Inspector';
import { ListToolbar, SelectionBar } from '@/components/ui/ListToolbar';
import OUTreePanel from '@/components/ui/OUTreePanel';
import { useConfirm, type ConfirmOptions } from '@/hooks/useConfirm';
import { installTopLayer } from '../helpers/top-layer';

beforeAll(installTopLayer);
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('Inspector', () => {
  const setup = (props: Partial<React.ComponentProps<typeof Inspector>> = {}) => {
    const onClose = vi.fn();
    const all = { open: true, onClose, title: 'Anna', onSave: vi.fn(), onDiscard: vi.fn(), ...props };
    const view = render(<Inspector {...all}>Body</Inspector>);
    return { ...all, ...view };
  };

  it('closes on Escape from anywhere on the page', () => {
    const { onClose } = setup();
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('leaves Escape to whoever has used it', () => {
    const { onClose } = setup();
    const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    event.preventDefault();
    document.body.dispatchEvent(event);
    expect(onClose).not.toHaveBeenCalled();
  });

  it('asks in its footer before changes are lost', () => {
    const { onClose, onDiscard } = setup({ changes: 2 });
    expect(screen.getByText('2 unsaved changes')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(onClose).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Keep editing' }));
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
    expect(onDiscard).toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('does not close or save again while it is saving', () => {
    const { onClose, onSave } = setup({ changes: 1, isSaving: true });
    fireEvent.keyDown(document.body, { key: 'Escape' });
    fireEvent.keyDown(screen.getByText('Body'), { key: 'Enter', ctrlKey: true });
    expect(onClose).not.toHaveBeenCalled();
    expect(onSave).not.toHaveBeenCalled();
    expect(screen.queryByText(/discard your/i)).toBeNull();
  });

  it('shows no footer before the first change, and an error even without one', () => {
    const { rerender } = setup();
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
    rerender(<Inspector open onClose={() => {}} title="Anna" error="Access denied" />);
    expect(screen.getByRole('alert').textContent).toContain('Access denied');
  });

  it('marks the first section also when the sections come after the frame', () => {
    const { rerender } = render(<Inspector open onClose={() => {}} title="Sales" />);
    const sections = ['Members', 'Details'].map((label) => ({ id: label, label, content: null }));
    rerender(<Inspector open onClose={() => {}} title="Sales" sections={sections} />);
    expect(screen.getByRole('button', { name: 'Members' }).getAttribute('aria-current')).toBe('true');
    expect(screen.getByRole('button', { name: 'Details' }).hasAttribute('aria-current')).toBe(false);
  });

  it('hides the old error while it saves again', () => {
    const props = { open: true, onClose: () => {}, title: 'Anna', onSave: () => {}, changes: 1, error: 'Access denied' };
    const { rerender } = render(<Inspector {...props} />);
    expect(screen.getByRole('alert').textContent).toContain('Access denied');
    rerender(<Inspector {...props} isSaving />);
    expect(screen.queryByText('Access denied')).toBeNull();
    expect(screen.getByText('Saving…')).toBeTruthy();
  });

  it('keeps unsaved changes when the session ends, and says how to go on', () => {
    const { rerender } = render(<Inspector open onClose={() => {}} title="Anna" onSave={() => {}} />);
    expect(mayGoToSignIn()).toBe(true);
    rerender(<Inspector open onClose={() => {}} title="Anna" onSave={() => {}} changes={1} error="Authentication required" />);
    let mayGo = true;
    act(() => void (mayGo = mayGoToSignIn()));
    expect(mayGo).toBe(false);
    expect(screen.getByRole('alert').textContent).toContain('Your session ended. Sign in in a new tab, then save again.');
    expect(screen.getByRole('link', { name: 'Sign in in a new tab' }).getAttribute('target')).toBe('_blank');
    expect(screen.queryByText('Authentication required')).toBeNull();
    rerender(<Inspector open onClose={() => {}} title="Anna" onSave={() => {}} changes={1} isSaving />);
    rerender(<Inspector open onClose={() => {}} title="Anna" onSave={() => {}} changes={1} />);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('brings the field into view when the footer appears over it', () => {
    const scroll = vi.fn();
    HTMLElement.prototype.scrollIntoView = scroll;
    const page = (changes: number) => (
      <Inspector open onClose={() => {}} title="Anna" onSave={() => {}} changes={changes}>
        <input aria-label="Phone" />
      </Inspector>
    );
    const { rerender } = render(page(0));
    screen.getByLabelText('Phone').focus();
    scroll.mockClear();
    rerender(page(1));
    expect(scroll.mock.contexts).toEqual([screen.getByLabelText('Phone')]);
    delete (HTMLElement.prototype as Partial<HTMLElement>).scrollIntoView;
  });

  it('moves the focus to the field of the section when the line with the focus goes with the save', () => {
    const page = (isSaving: boolean, hasLine: boolean) => (
      <Inspector
        open
        onClose={() => {}}
        title="Sales"
        onSave={() => {}}
        changes={hasLine ? 1 : 0}
        isSaving={isSaving}
        sections={[
          { id: 'details', label: 'Details', content: <input aria-label="Description" /> },
          {
            id: 'members',
            label: 'Members',
            content: (
              <>
                <input aria-label="Add members" />
                <ul>{hasLine && <MembershipItem dn="CN=Anna,DC=x" name="Anna" icon={null} state="removed" onUndo={() => {}} />}</ul>
              </>
            ),
          },
        ]}
      />
    );
    const { rerender } = render(page(false, true));
    screen.getByRole('button', { name: /^Undo: Anna/ }).focus();
    rerender(page(true, true));
    rerender(page(false, false));
    expect(document.activeElement).toBe(screen.getByLabelText('Add members'));
  });

  it('goes to the next object with J, but not from a field', () => {
    const onNext = vi.fn();
    render(
      <Inspector open onClose={() => {}} title="Anna" onNext={onNext}>
        <input aria-label="Phone" />
      </Inspector>
    );
    fireEvent.keyDown(screen.getByLabelText('Phone'), { key: 'j' });
    expect(onNext).not.toHaveBeenCalled();
    fireEvent.keyDown(screen.getByRole('heading', { name: 'Anna' }), { key: 'j' });
    expect(onNext).toHaveBeenCalledTimes(1);
  });

  it('keeps its last content while it leaves, then is gone', async () => {
    const { rerender } = setup();
    rerender(<Inspector open={false} onClose={() => {}} title="" />);
    expect(screen.getByText('Body')).toBeTruthy();
    await waitFor(() => expect(screen.queryByText('Body')).toBeNull());
  });

  it('becomes a modal sheet on a narrow window and keeps what was typed', () => {
    let notify = () => {};
    const query = { matches: true, addEventListener: (_: string, f: () => void) => (notify = f), removeEventListener: () => {} };
    vi.stubGlobal('matchMedia', () => query);
    render(
      <Inspector open onClose={() => {}} title="Anna">
        <input aria-label="Phone" />
      </Inspector>
    );
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.change(screen.getByLabelText('Phone'), { target: { value: '123' } });
    query.matches = false;
    act(() => notify());
    const sheet = screen.getByRole('dialog', { name: 'Anna' });
    expect((within(sheet).getByLabelText('Phone') as HTMLInputElement).value).toBe('123');
  });
});

describe('InlineField', () => {
  it('takes back with Escape what was typed, and only then lets Escape through', () => {
    const outer = vi.fn();
    const Field = () => {
      const [value, setValue] = useState('old');
      return (
        <div onKeyDown={(e) => !e.defaultPrevented && outer()}>
          <InlineField label="Phone" value={value} onChange={(e) => setValue((e.target as HTMLInputElement).value)} />
        </div>
      );
    };
    render(<Field />);
    const field = screen.getByLabelText('Phone') as HTMLInputElement;
    field.focus();
    fireEvent.change(field, { target: { value: 'new' } });
    fireEvent.keyDown(field, { key: 'Escape' });
    expect(field.value).toBe('old');
    expect(outer).not.toHaveBeenCalled();
    fireEvent.keyDown(field, { key: 'Escape' });
    expect(outer).toHaveBeenCalledTimes(1);
  });
});

describe('InlineText', () => {
  const parts = (text: string) => {
    const { container, unmount } = render(<InlineText mono>{text}</InlineText>);
    const html = container.querySelector('span span')!.innerHTML;
    unmount();
    return html.split('<wbr>');
  };
  it('breaks a DN after its commas and a network path after its backslashes', () => {
    expect(parts('CN=Roe\\, Jane,OU=Staff')).toEqual(['CN=Roe\\, Jane,', 'OU=Staff']);
    expect(parts('\\\\example.test\\sysvol\\Policies')).toEqual(['\\\\example.test\\', 'sysvol\\', 'Policies']);
  });
});

describe('InlineField in an Inspector', () => {
  function Editor({ save }: { save: () => Promise<void> }) {
    const [saved, setSaved] = useState('old');
    const [value, setValue] = useState('old');
    const [isSaving, setIsSaving] = useState(false);
    const [isOpen, setIsOpen] = useState(true);
    const onSave = async () => {
      setIsSaving(true);
      await save().then(() => setSaved(value), () => {});
      setIsSaving(false);
    };
    return (
      <Inspector open={isOpen} onClose={() => setIsOpen(false)} title="Anna" changes={value === saved ? 0 : 1} onDiscard={() => setValue(saved)} onSave={onSave} isSaving={isSaving}>
        <InlineField label="Phone" value={value} changed={value !== saved} onChange={(e) => setValue((e.target as HTMLInputElement).value)} />
      </Inspector>
    );
  }
  const edit = () => {
    const field = screen.getByLabelText(/Phone/) as HTMLInputElement;
    field.focus();
    fireEvent.change(field, { target: { value: 'new' } });
    fireEvent.keyDown(field, { key: 'Enter', ctrlKey: true });
    return field;
  };

  it('cannot be changed while a save is running, and keeps the edit when the save fails', async () => {
    let fail = () => {};
    render(<Editor save={() => new Promise((_, reject) => (fail = () => reject(new Error('x'))))} />);
    const field = edit();
    expect(field.closest('[inert]')).not.toBeNull();
    fireEvent.keyDown(document.body, { key: 'Escape' });
    await act(async () => fail());
    expect(field.closest('[inert]')).toBeNull();
    expect(field.value).toBe('new');
    expect(screen.getByText('1 unsaved change')).toBeTruthy();
  });

  it('does not bring the old value back with Escape after a save', async () => {
    render(<Editor save={() => Promise.resolve()} />);
    const field = edit();
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Save' })).toBeNull());
    fireEvent.keyDown(field, { key: 'Escape' });
    expect(field.value).toBe('new');
    await waitFor(() => expect(screen.queryByLabelText(/Phone/)).toBeNull());
  });
});

describe('FormDialog', () => {
  const setup = (props: Partial<React.ComponentProps<typeof FormDialog>> = {}) => {
    const onClose = vi.fn();
    render(
      <FormDialog isOpen onClose={onClose} title="New user" submitLabel="Create user" onSubmit={() => {}} {...props}>
        <input aria-label="Name" />
      </FormDialog>
    );
    return { onClose };
  };

  it('shows a failure in the dialog and stays open', async () => {
    const { onClose } = setup({ isDirty: true, onSubmit: () => Promise.reject(new Error('The name is taken')) });
    fireEvent.keyDown(screen.getByLabelText('Name'), { key: 'Enter', ctrlKey: true });
    expect((await screen.findByRole('alert')).textContent).toContain('The name is taken');
    expect(onClose).not.toHaveBeenCalled();
  });

  it('does not close while it is sending', async () => {
    let finish = () => {};
    const onSubmit = vi.fn(() => new Promise<void>((resolve) => (finish = resolve)));
    const { onClose } = setup({ onSubmit });
    fireEvent.click(screen.getByRole('button', { name: 'Create user' }));
    fireEvent(screen.getByRole('dialog'), new Event('cancel', { cancelable: true }));
    fireEvent.submit(screen.getByLabelText('Name').closest('form')!);
    expect(onClose).not.toHaveBeenCalled();
    expect(onSubmit).toHaveBeenCalledTimes(1);
    await act(async () => finish());
    fireEvent(screen.getByRole('dialog'), new Event('cancel', { cancelable: true }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('stays open when the browser closes it against the question', () => {
    const { onClose } = setup({ isDirty: true });
    const dialog = screen.getByRole('dialog') as HTMLDialogElement;
    fireEvent(dialog, new Event('cancel', { cancelable: true }));
    act(() => dialog.close());
    expect(dialog.open).toBe(true);
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Keep editing' })).toBeTruthy();
  });

  it('asks before typed text is lost', () => {
    const { onClose } = setup({ isDirty: true });
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('useConfirm', () => {
  const answers: boolean[] = [];
  function Page(options: Partial<ConfirmOptions>) {
    const { confirm, confirmDialog } = useConfirm();
    return (
      <>
        <button type="button" onClick={async () => answers.push(await confirm({ title: 'Delete Anna?', body: 'Gone.', confirmLabel: 'Delete user', action: () => {}, ...options }))}>
          Ask
        </button>
        {confirmDialog}
      </>
    );
  }
  afterEach(() => answers.splice(0));

  it('answers false on Cancel', async () => {
    const action = vi.fn();
    render(<Page action={action} />);
    fireEvent.click(screen.getByText('Ask'));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(answers).toEqual([false]));
    expect(action).not.toHaveBeenCalled();
  });

  it('asks for the name when the server wants it, shows a failure, and succeeds in the end', async () => {
    const action = vi
      .fn()
      .mockRejectedValueOnce(Object.assign(new Error('Type its name'), { code: 'name_required' }))
      .mockRejectedValueOnce(new Error('Access denied'))
      .mockResolvedValueOnce(undefined);
    render(<Page action={action} name="anna" />);
    fireEvent.click(screen.getByText('Ask'));
    const button = () => screen.getByRole('button', { name: 'Delete user' }) as HTMLButtonElement;
    fireEvent.click(button());
    const field = await screen.findByLabelText(/type anna to confirm/i);
    expect(button().disabled).toBe(true);
    fireEvent.change(field, { target: { value: 'anna' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    expect((await screen.findByRole('alert')).textContent).toContain('Access denied');
    expect(answers).toEqual([]);
    fireEvent.click(button());
    await waitFor(() => expect(answers).toEqual([true]));
    expect(action.mock.calls).toEqual([[undefined], ['anna'], ['anna']]);
  });
});

describe('FilterButton', () => {
  it('names its choice and has a cross of its own', () => {
    const onChange = vi.fn();
    const options = [{ value: 'on', label: 'Enabled' }, { value: 'off', label: 'Disabled' }] as const;
    const { rerender } = render(<FilterButton label="Status" options={options} value={undefined} onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: 'Status' }));
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'Disabled' }));
    expect(onChange).toHaveBeenLastCalledWith('off');
    expect(screen.queryByRole('menuitemradio')).toBeNull();

    rerender(<FilterButton label="Status" options={options} value="off" onChange={onChange} />);
    expect(screen.getByRole('button', { name: 'Status: Disabled' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Clear filter Status' }));
    expect(onChange).toHaveBeenLastCalledWith(undefined);
  });
});

describe('a panel that hangs on its button', () => {
  it('gives the focus back when it closes', () => {
    render(<FilterButton label="Status" options={[{ value: 'on', label: 'Enabled' }]} value={undefined} onChange={() => {}} />);
    const button = screen.getByRole('button', { name: 'Status' });
    fireEvent.click(button);
    screen.getByRole('menuitemradio', { name: 'Enabled' }).focus();
    act(() => screen.getByRole('menu').hidePopover());
    expect(document.activeElement).toBe(button);
    expect(screen.queryByRole('menuitemradio')).toBeNull();
  });
});

describe('ListToolbar', () => {
  const FILTERS = ['Status', 'Type', 'OU'];
  const toolbar = (set?: string) => (
    <ListToolbar search={<input />}>
      {FILTERS.map((label) => (
        <FilterButton key={label} label={label} options={[{ value: 'a', label: 'One' }]} value={label === set ? 'a' : undefined} onChange={() => {}} />
      ))}
    </ListToolbar>
  );
  /** Every filter is 100px wide in a row of `width`. */
  const measure = (width: number) => {
    vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: () => {}, removeEventListener: () => {} }));
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(100);
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(width);
    vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockReturnValue(320);
  };
  const inRow = () => FILTERS.filter((label) => !screen.getAllByRole('button', { name: new RegExp(`^${label}`) })[0].parentElement!.hasAttribute('data-folded'));

  it('shows every filter where there is room', () => {
    measure(400);
    render(toolbar());
    expect(inRow()).toEqual(FILTERS);
    expect(screen.queryByRole('button', { name: 'More filters' })).toBeNull();
  });

  it('puts filters without room behind "More", but never one that is set', () => {
    measure(300);
    const { rerender } = render(toolbar());
    expect(inRow()).toEqual(['Status', 'Type']);
    rerender(toolbar('OU'));
    expect(inRow()).toEqual(['Status', 'OU']);
    fireEvent.click(screen.getByRole('button', { name: 'More filters' }));
    const behind = [...within(screen.getByRole('dialog', { name: 'More filters' })).getAllByRole('button', { name: /^(Status|Type|OU)/ })];
    expect(behind.filter((button) => !button.parentElement!.hasAttribute('data-folded')).map((button) => button.textContent)).toEqual(['Type']);
  });
});

describe('SelectionBar', () => {
  const bar = (count: number, more: { total?: number; isSelectingAll?: boolean } = {}) => (
    <SelectionBar count={count} onClear={() => {}} onSelectAll={() => {}} {...more}>
      {null}
    </SelectionBar>
  );
  const button = () => screen.queryByRole('button', { name: /^Select all/ })?.textContent;

  it('offers everything with its number, or without one while nobody knows it', () => {
    const { rerender } = render(bar(2, { total: 7 }));
    expect(button()).toBe('Select all 7');
    rerender(bar(7, { total: 7 }));
    expect(button()).toBeUndefined();
    rerender(bar(2));
    expect(button()).toBe('Select all');
  });

  it('stops to offer it once everything is selected, but not after a failure', () => {
    const { rerender } = render(bar(2));
    rerender(bar(2, { isSelectingAll: true }));
    rerender(bar(2));
    expect(button()).toBe('Select all');
    rerender(bar(2, { isSelectingAll: true }));
    rerender(bar(205));
    expect(button()).toBeUndefined();
    rerender(bar(204));
    expect(button()).toBe('Select all');
  });
});

describe('OUTreePanel', () => {
  const ous = [
    { name: 'Staff', dn: 'OU=Staff,DC=x' },
    { name: 'Users', dn: 'OU=Users,OU=Staff,DC=x' },
    { name: 'Servers', dn: 'OU=Servers,DC=x' },
    { name: 'Users', dn: 'OU=Users,OU=Servers,DC=x' },
  ];

  it('opens at the chosen OU', () => {
    render(<OUTreePanel ous={ous} value="OU=Users,OU=Staff,DC=x" onSelect={() => {}} clearLabel="All OUs" />);
    expect(screen.getAllByRole('treeitem').map((item) => item.textContent)).toEqual(['All OUs', 'Servers', 'Staff', 'Users']);
    expect(screen.getByRole('treeitem', { selected: true }).textContent).toBe('Users');
  });

  it('marks nothing until somebody looks, and Enter then neither chooses nor submits', () => {
    const onSelect = vi.fn();
    render(<OUTreePanel ous={ous} onSelect={onSelect} />);
    const field = screen.getByRole('combobox');
    expect(field.hasAttribute('aria-activedescendant')).toBe(false);
    expect(fireEvent.keyDown(field, { key: 'Enter' })).toBe(false);
    expect(onSelect).not.toHaveBeenCalled();
    fireEvent.keyDown(field, { key: 'ArrowDown' });
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(onSelect).toHaveBeenCalledWith('OU=Servers,DC=x');
  });

  it('tells apart two OUs with the same name in a search, and picks with Enter', () => {
    const onSelect = vi.fn();
    render(<OUTreePanel ous={ous} onSelect={onSelect} />);
    const field = screen.getByRole('combobox');
    fireEvent.change(field, { target: { value: 'user' } });
    expect(screen.getAllByRole('treeitem').map((item) => item.textContent)).toEqual(['UsersStaff', 'UsersServers']);
    fireEvent.keyDown(field, { key: 'ArrowDown' });
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(onSelect).toHaveBeenCalledWith('OU=Users,OU=Servers,DC=x');
  });
});

describe('DirectoryPicker', () => {
  const people = ['Anna', 'Andris', 'Zane'].map((name) => ({ dn: `CN=${name},DC=x`, displayName: name, samAccountName: name.toLowerCase(), userAccountControl: 512 }));
  const answer = (items: unknown[], status = 200) => new Response(JSON.stringify(status === 200 ? { items, total: items.length, page: 1, totalPages: 1 } : { error: 'No' }), { status });
  const search = (respond: (term: string) => Promise<Response> | Response) =>
    vi.stubGlobal('fetch', vi.fn(async (url: string) => respond(new URL(url, 'http://x').searchParams.get('search') ?? '')));
  const byName = (term: string) => answer(people.filter((p) => p.displayName.toLowerCase().includes(term)));

  function Multi({ exclude }: { exclude?: string[] }) {
    const [value, setValue] = useState<PickedEntry[]>([]);
    return <DirectoryPicker multiple kinds={['user']} label="Members" value={value} onChange={setValue} exclude={exclude} excludeNote="Already a member" />;
  }
  const show = (node: React.ReactNode) =>
    render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{node}</QueryClientProvider>);
  const field = () => screen.getByRole('combobox', { name: 'Members' }) as HTMLInputElement;
  const type = (value: string) => {
    field().focus();
    fireEvent.change(field(), { target: { value } });
  };

  it('picks with Enter and is ready for the next name', async () => {
    search(byName);
    show(<Multi />);
    type('an');
    await screen.findByRole('option', { name: /Andris/ });
    await waitFor(() => {
      fireEvent.keyDown(field(), { key: 'ArrowDown' });
      expect(field().getAttribute('aria-activedescendant')).toMatch(/-1$/);
    });
    await waitFor(() => {
      fireEvent.keyDown(field(), { key: 'Enter' });
      expect(field().value).toBe('');
    });
    expect(within(screen.getByRole('list', { name: 'Chosen' })).getByText('Andris')).toBeTruthy();
    expect(document.activeElement).toBe(field());
  });

  it('shows who is a member already and does not add them', async () => {
    search(byName);
    show(<Multi exclude={['cn=zane,dc=x']} />);
    type('zane');
    const option = await screen.findByRole('option', { name: /Zane/ });
    expect(option.textContent).toContain('Already a member');
    fireEvent.click(option);
    expect(screen.queryByRole('list', { name: 'Chosen' })).toBeNull();
  });

  it('says when nobody matches, and says something else when the search failed', async () => {
    search((term) => (term === 'broken' ? answer([], 500) : answer([])));
    show(<Multi />);
    type('nobody');
    expect(await screen.findByText('Nothing matches “nobody”.')).toBeTruthy();
    type('broken');
    expect((await screen.findByRole('alert')).textContent).toContain('The search for users failed.');
    expect(screen.queryByText(/matches/)).toBeNull();
  });

  it('closes only its list on Escape', async () => {
    search(byName);
    show(<Multi />);
    type('anna');
    await screen.findByRole('option', { name: /Anna/ });
    expect(fireEvent.keyDown(field(), { key: 'Escape' })).toBe(false);
    expect(screen.queryByRole('option')).toBeNull();
    expect(field().value).toBe('anna');
  });

  it('shows one chosen object by name, and clears it', () => {
    const onChange = vi.fn();
    show(<DirectoryPicker label="Manager" kinds={['user']} value={{ dn: 'CN=Smith\\, John,DC=x' }} onChange={onChange} />);
    expect(screen.getByRole('button', { name: 'Manager: Smith, John. Change' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Clear Manager' }));
    expect(onChange).toHaveBeenCalledWith(null);
  });
});
