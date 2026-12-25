# AD Manager design system

A console that administrators use all day. It should feel like a native professional tool: quiet, fast, exact. Three rules decide most questions:

1. **The data is the loudest thing on the screen.** Frames, icons and buttons step back.
2. **The interface never claims more than it knows.** Unknown is "—", never "Never" or "Yes".
3. **What is done a hundred times a day does not animate.**

Next.js App Router, React, Tailwind CSS 4, CSS custom properties. Current Chrome and Edge only. Shared parts are in `src/components/ui`; use them before you write markup.

## Shell

The window is a grey canvas. The sidebar lies on it without an edge, and the page is one white panel, inset by 8px. Only the content of the panel scrolls. There is no header bar on the desktop.

| Width | Sidebar | Object that is open |
|---|---|---|
| from 1280px | 232px with names | second panel at the right, 480px (560px from 1600px) |
| 768 to 1279px | 56px, icons with tooltips | sheet from the right |
| below 768px | top bar and bottom bar, "More" opens a sheet | sheet from below |

- `components/layout/DashboardLayout.tsx` starts with the contract: the slot for the inspector, the padding of a page, unsaved changes, addresses of the search.
- `<main id="main-content">` scrolls and is the container `@container/workspace`. Sticky parts use `top: 0`.
- The side padding of a page is `--page-x` (16, 20, 24px). A table cancels it with `TABLE_SURFACE` and runs from edge to edge.
- Navigation is defined once, in `layout/navigation.tsx`. The sidebar, the phone and the search read it. Every item has an icon of its own.
- Pages outside the product (sign-in, 404, errors) use `layout/EntryFrame`: one column of 400px on the canvas, the mark above and one panel, nothing beside it. Only the setup keeps the shell, with its steps in the place of the navigation (`app/setup/SetupFrame`). `layout/PageMessage` is the text of a 404 or an error, inside the shell too.
- Personal things (passkeys, theme, signing out) are behind the account button, not in the navigation.

## Page

1. `PageHeader`: title, `count` beside it, on the right at most two quiet buttons and then the one primary button.
2. `ListToolbar`: one 32px row with `SearchField`, then `FilterButton`s; Columns and Export as icon buttons at the end. It stays on top while the rows scroll. Selected rows replace the filters with `SelectionBar`, at the same height. "Select all" has a number only when the total is known; while it is an estimate, leave `total` out. Filters without room go behind "More" by themselves; one that is set always stays in the row. On a phone the filters scroll.
3. `Table`: header 32px, rows 44px (audit log 36px), one line per row, no card around it. In the header, ink marks the sorted column. A title column whose text follows an icon sets `leadingIcon`, so that the second line on a phone starts under the text.

`app/dashboard/users` is the reference for a list page: `page.tsx` only puts the parts together, `columns.ts` holds the layout of the columns for the page and its placeholder, `useUserColumns` the cells, `useUserActions` what one row can do, `useUsersSelectionBar` what a selection can do. The parts of a person that other pages need are in `components/users`, those of a group in `components/groups`.

Three hooks hold what every list repeats: `useOpenRow` (the open object, previous and next, what happens after a delete or a move), `useWholeList` ("Select all" and the CSV file, with the rows that are not loaded) and `useBulkRun` (the message of a bulk action with Undo). `MoveObjectsDialog` moves anything with a DN. The computers page is built on them.

Tables, the OU workspace and the org chart use the full width. Text, facts and forms do not: about 1600px for Home, 720px for settings and passkeys, aligned left with the title.

**Paper.** A list is printed with all its loaded rows and the header of the table on every page, without the shell, the toolbar and the buttons of the page head, and always in the light theme. `globals.css` opens the boxes around `<main>`, `list.module.css` does the table. Give buttons elsewhere on a page of lists `print:hidden`.

**No card inside a card.** The page already is a surface. Group with space and a heading first, then with a hairline, and only then with `Card`.

## Which container

| Job | Use |
|---|---|
| Read or change a user, group, computer, policy or audit event | `Inspector`, with `?id=` in the address |
| Create something, reset a password, copy groups, move, link | `FormDialog`, centred |
| Confirm what cannot be undone or concerns Tier-0 | `useConfirm` |
| Choose from a few actions | `DropdownMenu` |
| Find a person, group, computer or OU | `DirectoryPicker`, with `withDomain` where the domain itself is a place too. Never a field for a typed DN |

Never a dialog on a dialog. A reversible action runs at once and offers Undo in the toast.

- Give a toast with Undo `about`: the DN of the object as it is now, or `linkName()` for the link of a policy. The next change of the same object then removes it, because its Undo would be wrong. Changes made with `useDirectoryMutation` announce themselves.
- Ctrl Z runs the newest Undo, except in a text field and in a centred dialog. After an action by key the toast stays for 20 seconds.
- When the session ends, an editor with unsaved changes keeps the page and offers to sign in in a new tab. `useUnsavedGuard` does this for `Inspector` and `FormDialog`. Ask `mayGoToSignIn()` before you send anybody to the sign-in page.

- Keep the state of a dialog with `useDialog`: the dialog exists only while it is open, so it starts afresh and no password stays in the page.
- A result page in a `FormDialog` passes `footer` and closes with the function that it receives. With `isDirty` and `question` it asks before something is lost that is shown only once.
- `NewPasswordField` and `IssuedPassword` (`components/users/NewPassword`) are the one way to set and to show a password.

## Colour

`src/styles/tokens.css` is the source. Components use the roles, never a ramp step, a hex value or a Tailwind colour.

| Role | Token |
|---|---|
| Canvas, panel, floating surface | `--color-bg-secondary`, `--color-bg-primary`, `--color-bg-raised` |
| Hover, active item, pressed | `--color-nav-hover`, `--color-nav-active`, `--color-press` |
| Quiet fill (track, badge) | `--color-bg-tertiary` |
| Text | `--color-text-primary`, `-secondary`, `-tertiary` |
| Primary button | `--color-ink`, `--color-ink-hover`, `--color-on-ink` |
| Accent for text and icons, for solid areas, for selection | `--color-accent`, `--color-accent-fill`, `--color-accent-tint` |
| Hairline, between rows, edge of a quiet button | `--color-border-primary`, `-subtle`, `-secondary` |
| Border of a field in a form, 3:1. The search above a list has only a hairline | `--color-border-control` |
| Status pill, status surface and text | `--color-badge-*`, `--color-tint-*` |

- **Ink and one accent.** The primary button is ink. In an inspector only an action that ends the state in its header is ink: Unlock for a locked account. Indigo means: selected, active filter, focus, link, switched on, the icon of the active page, the brand mark. Nothing else.
- Red is for deletion and errors, amber for attention, green for a confirmed good state. Information is grey.
- Colour never stands alone. A word or an icon says the same.
- Put only icons on `--color-accent-fill`; white text on it is too weak in the dark theme.

**A normal state has no badge.** "Enabled" is plain text, "Disabled" is quieter text with an icon, "Locked" and "Expired" are pills. `StatusBadge` does this.

## Edges and elevation

- A flat surface has a translucent ring: `shadow-[var(--shadow-ring)]`. No grey border together with a shadow.
- A shadow means that something floats: `--shadow-menu` and `--shadow-dialog`. Both contain their ring.
- Radius 6 for rows and small controls, 8 for buttons and fields, 10 for menus, 12 for panels, 16 for dialogs. Nested corners are concentric: inner radius = outer radius minus padding.

## Type

Geist Sans and Geist Mono come from the npm package `geist` through `next/font`, so neither the build nor the browser needs the internet. They contain Latvian and Cyrillic letters.

| Text | Size |
|---|---|
| Page title | `text-xl` 20px, 600 |
| Title of a dialog or inspector | `text-lg` 17px, 600 |
| Interface: lists, buttons, menus, labels | `text-sm` 13px, names 500 |
| Value in a field | 14px; 16px on a phone, because iOS zooms on less |
| Secondary | `text-xs` 12px, the smallest size on a desktop |

- Nothing is heavier than 600. Hierarchy comes from space and colour before size.
- `tabular-nums` for counts, times and columns of numbers.
- `font-mono` only for what people copy or compare: DN, SID, sAMAccountName, IP address.
- Icons: lucide, 16px, tertiary or secondary colour. One icon never stands for two things.
- `text-[var(--text-sm)]` compiles to a colour. Write `text-sm`.

## Components

| Need | Use |
|---|---|
| Button | `Button`: `primary`, `outline`, `secondary`, `ghost`, `danger` (deletion only). Sizes 24, 28, 32, 36, 44px |
| Button without text | `IconButton` inside a `Tooltip` with the same text |
| Not allowed, and the person may wonder | `disabledReason` on `Button` and `DropdownMenuItem`. A tap shows it too |
| Action that is running | `isLoading`; the button keeps its width and the focus |
| Link that looks like a button | `buttonClasses()` |
| Link as a value: in a fact, a detail row, a sentence | `LINK` from `classes.ts`: indigo, underlined on hover. The name in a line of a list (member, group, linked OU) stays ink |
| One of two to four views | `SegmentedControl` |
| Sections of an object or page | `Tabs`. The section switch of `Inspector` has the same look (`sectionTab`), but scrolls to its section |
| Saved with a form, takes effect at once | `Checkbox`, `Switch` |
| Message in the page or dialog | `Alert` |
| Name that another object has | `useTakenName` from `components/directory`: the error of its field, not of the dialog |
| Finished work | `useToast` |
| Nothing to show, failed loading | `EmptyState`, `ErrorState` |
| One part of a page that failed | `layout/LoadFailure`, a line in its place |
| Facts for reading, in a page | `FactList`, `Fact` from `components/settings` |
| Member of a group, group of a person, with Undo until it is saved | `MembershipItem` |
| End of a list that loads on scroll | `InfiniteListFooter` |
| Loading | `Skeleton`, `SkeletonText`, `SkeletonField`; `Table` has its own |
| Control that asks an open editor before it leaves | `ShellLink`, or `mayLeave()` from `layout/leave` |

A value exported from a `'use client'` file is only a reference in a server component. Class lists that both need are in `components/ui/classes.ts`.

### Search (Ctrl K)

Finds users, groups, computers, OUs and pages. Enter opens. Ctrl Enter resets the password of the marked user and Alt Enter unlocks a locked one: the users page gets `?id=…&action=reset-password` or `&action=unlock`. Such an address does nothing by itself: the action runs only when it was chosen in the search of the same window. The search does nothing while a centred dialog is open, because that may show a password that exists only there.

## States

- **Loading:** a skeleton with the size of the content. When new data replaces old data, the old rows stay and are dimmed.
- **Empty:** one sentence, and only for the question that was answered: while the next answer is on its way, `Table` with `isUpdating` shows its skeleton. After a filter it names the filter and offers "Clear filters". No decorative icon.
- **Error:** what failed and "Try again". A failure is never an empty list or a zero.
- **Failed action:** an `Alert` in the dialog or inspector, above its buttons. What was typed stays. Toasts report finished work only.
- **Partly failed:** what failed stays selected.

## Text

Short, in the words of an AD administrator. Sentence case. Buttons are a verb with an object. No exclamation marks, no "successfully", no "please". An error says what to do next.

Dates read "22 Dec 2026, 21:55". Within 24 hours they are relative with the exact time in the title. The audit log always shows exact times, because people compare them with other logs. Exports use ISO 8601.

## Motion

| What | In | Out | Token |
|---|---|---|---|
| Press, scale .97 | 100ms | 160ms | `--duration-press-*` |
| Tooltip | 125ms | 80ms | `--duration-tooltip-*` |
| Menu, popover | 140ms | 90ms | `--duration-menu-*` |
| Dialog | 200ms | 120ms | `--duration-dialog-*` |
| Inspector, sheet | 240ms | 160ms | `--duration-sheet-*` |
| Toast | 250ms | 160ms | `--duration-toast-*` |

`globals.css` moves every `[popover]`, `<dialog>`, `dialog.sheet`, `.inspector-panel` and toast. A component does not write its own entrance.

- `--ease-out` for what comes and goes, `--ease-sheet` for sheets, `--ease-in-out` for what moves on the screen. Never ease-in.
- **Nothing moves for a key.** `SurfaceEffects` marks the last input on `<html data-input>`, and surfaces then open and close at once. Search, tabs, sorting and moving between rows never move.
- Nothing moves on page load.
- Transitions, not keyframes, except for spinners and skeletons: a transition turns back from where it is.
- A menu grows from its trigger. What is leaving takes no clicks.
- Multiply a distance with `--shift` and scale with `--press-scale` or `--enter-scale`. With reduced motion these switch movement off and the fades stay.
- Anything that is pressed as a whole takes `PRESS` from `classes.ts`; rows and menu items darken instead.

## Accessibility

- Text 4.5:1 on canvas, panel and raised surface, field borders 3:1, in both themes. `src/__tests__/styles/tokens.test.ts` guards this, and also that no component uses a token that does not exist.
- One focus mark per control: the outline of the base layer, or the border and glow of a field.
- Targets are 44px on a coarse pointer, at every width.
- Everything works by keyboard: arrows in menus, tabs, trees and lists, "/" for the search of a list, Ctrl K for everything, Escape to leave.
- What had the focus may disappear with its row or its selection. `returnFocusToList()` then takes the focus back to the list, without rows to its search, and never leaves it on nothing.
- The accessible name contains the visible text.

## Before you commit

Look at the page at 1440, 1280, 768, 375 and 2560, in light and dark, with an open object, a selection, an empty search and a failed request. Then run the type check, `npm run lint` and `npm test`.
