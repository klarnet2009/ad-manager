/**
 * UI Components Index
 * Exports all reusable UI components
 */

// Button
export { default as Button, IconButton } from './Button';
export { buttonClasses, FILTER_ITEM, TABLE_SURFACE } from './classes';
export type { ButtonProps, IconButtonProps, ButtonVariant, ButtonSize } from './Button';

// Input & Textarea
export { default as Input } from './Input';
export { Textarea } from './Input';
export type { InputProps, TextareaProps } from './Input';

// Select
export { default as Select } from './Select';
export type { SelectProps } from './Select';

// Switch
export { default as Switch } from './Switch';
export type { SwitchProps } from './Switch';

// Modal
export { default as Modal } from './Modal';
export { ConfirmModal } from './Modal';
export type { ModalProps, ConfirmModalProps } from './Modal';

// Toast
export { ToastProvider, useToast } from './Toast';
export type { Toast, ToastType } from './Toast';

// Table
export { default as Table } from './Table';
export { DataTable } from './Table';
export type { TableProps, TableColumn, DataTableProps } from './Table';

// Empty State
export { default as EmptyState, ErrorState } from './EmptyState';
export type { EmptyStateProps } from './EmptyState';

// Badge
export { default as Badge } from './Badge';
export { StatusBadge, CountBadge } from './Badge';
export type { BadgeProps, BadgeVariant } from './Badge';

// Skeleton
export { default as Skeleton } from './Skeleton';
export { SkeletonText, SkeletonCircle, SkeletonCard, SkeletonTable, SkeletonStat, SkeletonField } from './Skeleton';
export type { SkeletonProps } from './Skeleton';

// Tree View
export { default as TreeView } from './TreeView';

// Spinner
export { default as Spinner } from './Spinner';
export type { SpinnerProps } from './Spinner';

// Page header (unified page-top layout)
export { default as PageHeader } from './PageHeader';
export { default as ResponsiveFilterBar } from './ResponsiveFilterBar';
export { ListToolbar, SelectionBar, SelectionAction } from './ListToolbar';
export { default as SearchField } from './SearchField';
export { default as ListFooter } from './ListFooter';
export { default as DateTime } from './DateTime';
export type { ResponsiveFilterBarProps } from './ResponsiveFilterBar';
export type { PageHeaderProps } from './PageHeader';


// Tabs (line / segmented, roving focus)
export { default as Tabs } from './Tabs';
export type { TabsProps, TabItem, TabsVariant, TabsSize } from './Tabs';

// Tooltip (hover + focus, delayed)
export { default as Tooltip } from './Tooltip';
export type { TooltipProps, TooltipSide } from './Tooltip';

// Dropdown menu (native popover, role=menu, arrow roving)
export { default as DropdownMenu, DropdownMenuItem, DropdownMenuSeparator } from './DropdownMenu';
export type {
  DropdownMenuProps,
  DropdownMenuItemProps,
  DropdownMenuSeparatorProps,
  DropdownMenuAlign,
} from './DropdownMenu';

// Breadcrumb (nav path, current aria-current=page)
export { default as Breadcrumb } from './Breadcrumb';
export type { BreadcrumbProps, BreadcrumbItem } from './Breadcrumb';

// Alert / Banner (inline page-level messaging)
export { default as Alert } from './Alert';
export type { AlertProps, AlertVariant } from './Alert';

// Card / MetricCard (surface + dashboard stat)
export { default as Card, CardHeader, CardBody, CardFooter, MetricCard } from './Card';
export type { CardProps, CardPadding, MetricCardProps, MetricTone } from './Card';

// Password Requirements checklist
export { default as PasswordRequirements } from './PasswordRequirements';
export type { PasswordRequirementsProps } from './PasswordRequirements';

// Entity Combobox (APG combobox autocomplete)
export { default as EntityCombobox } from './EntityCombobox';
export type { EntityComboboxProps, EntityComboboxOption } from './EntityCombobox';

// Error Boundary
export { ErrorBoundary, ErrorBoundaryFallback } from './ErrorBoundary';
export type { ErrorBoundaryFallbackProps } from './ErrorBoundary';

// Column Visibility Dropdown
export { default as ColumnVisibilityDropdown } from './ColumnVisibilityDropdown';
export type { ColumnVisibilityDropdownProps } from './ColumnVisibilityDropdown';

// Tier-0 Safeguard Badge
export { default as Tier0Badge } from './Tier0Badge';
export type { Tier0BadgeProps } from './Tier0Badge';
