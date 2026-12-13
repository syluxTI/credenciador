// Barrel público do design system do HorsePass. Telas importam apenas daqui: '@/design-system'.
export { cn } from './utils/cn';
export { MotionRoot } from './utils/MotionRoot';
export { SvgFilters } from './utils/SvgFilters';
export { SPRING } from './utils/motion-tokens';

export { Button, type ButtonProps } from './actions/Button';
export { IconButton, type IconButtonProps } from './actions/IconButton';
export { Fab, type FabProps } from './actions/Fab';

export { Field, type FieldProps } from './forms/Field';
export { useFieldControl, type FieldControlProps } from './forms/field-context';
export { Input, Textarea, type InputProps, type TextareaProps } from './forms/Input';
export { Range, type RangeProps } from './forms/Range';
export { PasswordInput, type PasswordInputProps } from './forms/PasswordInput';
export { DocumentInput, type DocumentInputProps } from './forms/DocumentInput';
export { OtpInput, type OtpInputProps } from './forms/OtpInput';
export { SearchField, type SearchFieldProps } from './forms/SearchField';
export { Select, type SelectProps, type SelectOption } from './forms/Select';
export { Checkbox, type CheckboxProps } from './forms/Checkbox';
export { Switch, type SwitchProps } from './forms/Switch';
export { SegmentedControl, type SegmentedControlProps } from './forms/SegmentedControl';
export { FileDropzone, type FileDropzoneProps } from './forms/FileDropzone';

export { Spinner, type SpinnerProps } from './feedback/Spinner';
export { Skeleton } from './feedback/Skeleton';
export { LoadingScreen } from './feedback/LoadingScreen';
export { EmptyState, type EmptyStateProps } from './feedback/EmptyState';
export { ErrorState, type ErrorStateProps } from './feedback/ErrorState';
export { InlineAlert, type InlineAlertProps, type AlertTone } from './feedback/InlineAlert';
export { Toaster } from './feedback/Toaster';
export { toast, notify, TOAST_DURATION } from './feedback/notify';

export {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
  CardFooter,
  type CardProps,
} from './surfaces/Card';
export { Sheet, type SheetProps } from './surfaces/Sheet';
export { Modal, type ModalProps } from './surfaces/Modal';
export { ConfirmDialog, type ConfirmDialogProps } from './surfaces/ConfirmDialog';
export {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuLabel,
  Tooltip,
  Popover,
  PopoverTrigger,
  PopoverContent,
  type TooltipProps,
} from './surfaces/Menus';
export { Tabs, TabsList, TabsTrigger, TabsContent } from './surfaces/Tabs';

export { AppShell, type AppShellProps } from './navigation/AppShell';
export { BottomNav, type BottomNavProps, type NavItem } from './navigation/BottomNav';
export { Sidebar, type SidebarProps } from './navigation/Sidebar';
export { PageHeader, type PageHeaderProps } from './navigation/PageHeader';
export { BackButton } from './navigation/BackButton';

export { DataTable, type DataTableProps, type DataTableColumn, type DataTableSort } from './data/DataTable';
export { Pagination, type PaginationProps } from './data/Pagination';
export { FilterBar } from './data/FilterBar';
export { ListRow, type ListRowProps } from './data/ListRow';
export { StatCard, type StatCardProps } from './data/StatCard';
export { Badge, type BadgeProps, type BadgeTone } from './data/Badge';
export { StatusBadge, type StatusBadgeProps, type StatusKind } from './data/StatusBadge';
export { Avatar, type AvatarProps } from './data/Avatar';
export { KeyValue, type KeyValueProps } from './data/KeyValue';
export { ProgressRing, type ProgressRingProps } from './data/ProgressRing';
export { Stepper, type StepperProps } from './data/Stepper';

// HorsePass: componentes e ícones próprios da identidade.
export {
  EnergyBar,
  type EnergyBarProps,
  type EnergyMilestone,
} from './identidade/EnergyBar';
export { MilestoneList, type MilestoneListProps } from './identidade/MilestoneList';
export { HeroValue, type HeroValueProps } from './identidade/HeroValue';
export { RankingRow, type RankingRowProps } from './identidade/RankingRow';
export { HourBars, type HourBarsProps } from './identidade/HourBars';
export { OwlTile, type OwlTileProps, type OwlTileSize } from './identidade/OwlTile';
export { HorsePassBottomBar, type HorsePassBottomBarProps, type BottomBarItem } from './identidade/HorsePassBottomBar';
export { TicketSeal, type TicketSealProps } from './identidade/TicketSeal';
export { StatusPill, type StatusPillProps, type StatusPillTone } from './identidade/StatusPill';
export { ExperienceLoader, type ExperienceLoaderProps } from './identidade/ExperienceLoader';
export {
  Logo,
  Wordmark,
  Glifo,
  BrandLoader,
  LOGO_PNG,
  LOGO_RAZAO,
  type LogoProps,
  type WordmarkProps,
  type BrandLoaderProps,
} from './identidade/marca';
export { LivePulse, type LivePulseProps } from './identidade/LivePulse';
export { BrandLogo, ProductLogo, type BrandName, type ProductName } from './identidade/logos';
export * from './identidade/icons';
export { AVATAR_COLORS, avatarColor } from './data/Avatar';
