# AD Manager design system

A quiet console for the administrators of one Active Directory domain. People use it all day, so it is dense, predictable and calm. Two rules decide most questions: **the data is the loudest thing on the screen**, and **the interface never claims more than it knows**.

Stack: Next.js App Router, React, Tailwind CSS v4, CSS custom properties. Shared parts live in `src/components/ui`; use them before you write markup.

## Page structure

Every list page has the same rhythm:

1. `PageHeader`: title, one line under it (the count, or what the page is for). On the right the page actions, in this order: Columns, Export CSV or Refresh, then the one primary button.
2. 24px, then the toolbar: `SearchField` first, then the filters. `ListToolbar` with `ResponsiveFilterBar` gives this layout; use `FILTER_ITEM` for the width of a filter.
3. 12px, then the data: `DataTable`, which brings its surface, loading, empty and error states.

- A page has at most one primary button.
- Selecting rows replaces the filters with `SelectionBar`, at the same height, so no row moves. The bar stays under the header while the page scrolls.
- On a phone (375px) the title and the main action share a row, filters collapse, tables become a list, and Columns and secondary exports are hidden. The first row is visible without scrolling.
- Only detail pages below a page of the navigation carry a `Breadcrumb`.
- Pages use the full width of the workspace. Limit the width of a form, not of a page.

## Tokens

`src/styles/tokens.css` is the source of truth. Components use the semantic tokens (`--color-bg-*`, `--color-text-*`, `--color-border-*`, `--color-tint-*`, `--color-badge-*`), never a hex value or a Tailwind palette colour.

| Purpose | Token |
|---|---|
| Page, surface, menus | `--color-bg-secondary`, `--color-bg-primary`, `--color-bg-raised` |
| Divider, edge of a menu | `--color-border-primary`, `--color-border-secondary` |
| Border of a field or outline button (3:1) | `--color-border-control` |
| Hover and press of a transparent control | `--color-nav-hover`, `--color-press` |
| Header and selection bar | `--material-chrome`, `--material-panel`, `--material-blur` |

Two traps:

- `text-[var(--text-sm)]` compiles to a colour. Write `text-sm`.
- A value exported from a `'use client'` file is only a reference in a server component. Class lists that both need are in `src/components/ui/classes.ts`.

### Colour

Indigo is the only accent: primary action, selection, links, focus. Red means an error or a destructive action. Amber means attention (expired, Tier-0, warning). Green means a confirmed good state. Colour never stands alone; an icon or a word says the same.

**A normal state has no badge.** "Enabled" is plain text, "Disabled" is a badge.

### Type

Segoe UI Variable with system fallbacks, no web fonts, because the tool runs in isolated networks. Titles 24px, dialog titles 18px, body 14px, secondary text 12px. Large text is set slightly tighter. Hierarchy comes from weight and space before boxes and size.

- Sentence case everywhere: navigation, titles, labels, buttons. Product names keep their capitals (Group Policies).
- Monospace only for values that people copy or compare: DN, SID, sAMAccountName, IP address. Counts and dates use tabular numerals in the normal font.

### Shape and elevation

Controls 8px, menus 10px, tables 12px. A shadow means that something floats. No card inside a card.

## Components

| Need | Use |
|---|---|
| Button, link that looks like one | `Button`, `IconButton`, `buttonClasses()` |
| Page top, toolbar, search | `PageHeader`, `ListToolbar`, `ResponsiveFilterBar`, `SearchField` |
| Selection | `SelectionBar`, `SelectionAction` |
| End of a list that loads on scroll | `ListFooter` |
| Table on its surface | `DataTable`; `Table` only inside another surface |
| Nothing to show, failed loading | `EmptyState`, `ErrorState` |
| Dialog, confirmation | `Modal`, `ConfirmModal` |
| Sections of a dialog or page | `Tabs` (line style) |
| Row actions | `DropdownMenu` |
| Date and time | `DateTime`, or `formatDateTime` and `formatRecent` from `lib/utils/ad-time` |
| Exceptional state, Tier-0 | `StatusBadge`, `Tier0Badge` |
| Result of an action | `useToast` |

### Dialogs

- The title names the action and the object: "Edit user — Anna Admin", "New group".
- The footer has Cancel as an outline button and the action on the right, named like the action. Without permission to edit there is only Close.
- Sections are line tabs, and the dialog keeps its height between them.
- Mark the first control with `data-autofocus`. Without a mark the title gets the focus.
- Escape and a click outside go through `onClose`, so unsaved changes are asked about. Focus returns to the control that opened the dialog.
- Confirm only what cannot be undone or is privileged. Cancel has the focus. Tier-0 objects ask for the typed name. For a reversible change, offer Undo in the toast.

## States

- **Loading:** a skeleton in the shape of the content. When fresh data replaces old data, the old rows stay. The button that was pressed shows the progress.
- **Empty:** what the page is for or why nothing matched, and the next step. No decorative icon.
- **Error:** what failed and "Try again". A failure is never an empty list, a zero or an old value that looks new.
- **Unknown:** "—" or nothing. "At least N" when the server has not finished counting.

## Text

Short, specific, in the words of an AD administrator. Buttons are verbs with an object. Error messages say what to do next.

Dates read "22 Dec 2026, 21:55". Within 24 hours they are relative ("5 min ago", "3 h ago") with the exact time in the title. The audit log always shows exact times, because people compare them with other logs. Exports use ISO 8601.

## Motion

- Motion answers an action. Nothing moves on page load.
- Transitions only, with `--duration-*` and `--ease-out` or `--ease-spring`, on `opacity`, `scale` and `translate`. A transition can be interrupted and turns back from where it is; a keyframe cannot.
- A surface leaves the way it came. Menus grow from their trigger.
- What is leaving takes no clicks.
- With `prefers-reduced-motion` the durations are zero and nothing changes size or place. Reduced transparency and more contrast make the materials solid.

## Accessibility

- Text 4.5:1, borders of controls 3:1, in both themes. `src/__tests__/styles/tokens.test.ts` guards the tokens.
- One visible focus mark per control. The default outline is in the base layer; a component with its own ring or field glow replaces it. Forced colours always get an outline.
- Touch targets are 44px on a coarse pointer, at every width.
- Everything works from the keyboard: arrows in menus, tabs and trees, Ctrl K for search, Escape to leave.
- Icon buttons have a name. Live regions are for changes, not for static labels.

## Before you commit

Look at the page at 1440, 768 and 375 in light and dark, with a selection, an empty search and a failed request. Then run the type check, `npm run lint` and `npm test`.
