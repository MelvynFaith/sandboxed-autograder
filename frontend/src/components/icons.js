import { createElement } from 'react'
import {
  Check,
  ChevronRight,
  Clock,
  ClipboardList,
  History,
  ListChecks,
  LogOut,
  Menu,
  Plus,
  Search,
  SunMoon,
  ShieldAlert,
  ShieldCheck,
  Inbox,
  TriangleAlert,
  UserRound,
  X,
  BookOpen,
} from 'lucide-react'

// The one place icons come from (lucide, ISC licence; inline SVG, so the CSP is untouched). Every icon
// is outline, 16 px, stroke 1.5 and decorative: the label next to it carries the meaning. A control
// that has only an icon must get its name from aria-label.
function outline(Icon) {
  function OutlineIcon({ size = 16, strokeWidth = 1.5, ...props }) {
    return createElement(Icon, { 'aria-hidden': 'true', size, strokeWidth, ...props })
  }
  OutlineIcon.displayName = `Outline${Icon.displayName ?? 'Icon'}`
  return OutlineIcon
}

export const AssignmentIcon = outline(ClipboardList)
export const HistoryIcon = outline(History)
export const CourseIcon = outline(BookOpen)
export const ManageIcon = outline(ListChecks)
export const AdminIcon = outline(ShieldCheck)
export const ProfileIcon = outline(UserRound)
export const LogoutIcon = outline(LogOut)
export const MenuIcon = outline(Menu)
export const CloseIcon = outline(X)
export const PlusIcon = outline(Plus)
export const SearchIcon = outline(Search)
export const ThemeIcon = outline(SunMoon)
export const ChevronIcon = outline(ChevronRight)
export const EmptyIcon = outline(Inbox)
export const PassMarkIcon = outline(Check)
export const FailMarkIcon = outline(X)
export const TimeMarkIcon = outline(Clock)
export const WarnMarkIcon = outline(TriangleAlert)
export const BlockedMarkIcon = outline(ShieldAlert)
