import { NavLink } from 'react-router-dom'
import { LogoutIcon, ProfileIcon } from '../components/icons.js'
import { Button } from '../components/ui/Button.jsx'
import { roleMenus } from './navigation.js'

// On the frame the current item is a white pill with a 1 px edge, the same step as the sheet it opens.
function itemClass({ isActive }) {
  return `flex items-center gap-2.5 rounded-md px-2.5 text-sm font-medium ${
    isActive
      ? 'bg-surface text-ink ring-1 ring-line'
      : 'text-muted hover:bg-surface/60 hover:text-ink'
  }`
}

// The links of a role, the profile, who is signed in and the way out. The same body sits in the side
// column on a wide screen and in the sheet menu on a narrow one; `onNavigate` lets the sheet close.
function SidebarBody({ label, onLogout, onNavigate, user }) {
  return (
    <>
      <nav aria-label={label} className="flex flex-1 flex-col">
        <ul className="space-y-0.5">
          {roleMenus[user.role].map(({ label: text, to, icon: Icon }) => (
            <li key={to}>
              <NavLink className={itemClass} onClick={onNavigate} to={to}>
                <Icon />
                {text}
              </NavLink>
            </li>
          ))}
        </ul>
        <ul className="mt-auto pt-4">
          <li>
            <NavLink className={itemClass} onClick={onNavigate} to="/profile">
              <ProfileIcon />
              Profil
            </NavLink>
          </li>
        </ul>
      </nav>
      <div className="space-y-2 border-t border-line pt-3">
        <div className="px-2.5">
          <p className="truncate text-sm font-medium" title={user.nama}>
            {user.nama}
          </p>
          <p className="truncate text-xs text-muted capitalize">{user.role}</p>
        </div>
        <Button className="w-full justify-start px-2.5" onClick={onLogout} variant="ghost">
          <LogoutIcon />
          Logout
        </Button>
      </div>
    </>
  )
}

export default SidebarBody
