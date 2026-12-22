import { NavLink } from 'react-router-dom'
import {
  FiGrid,
  FiClipboard,
  FiFileText,
  FiUsers,
  FiShoppingBag,
  FiList,
  FiMessageSquare,
  FiUser,
  FiLogOut,
  FiShield,
  FiX,
} from 'react-icons/fi'
import Logo from './common/Logo.jsx'
import { getAdminInitials } from '../utils/adminInitials.js'
import './Sidebar.css'

// `roles` lists who can see each item. Keep this in sync with ROUTE_ACCESS
// in AdminLayout.jsx, which enforces the same rule at the route level (a
// role-filtered nav link is UX only — the route guard is what actually
// stops direct navigation to a page a role shouldn't see).
const NAV_ITEMS = [
  { group: 'Workspace', to: '/dashboard', label: 'Dashboard', icon: FiGrid, roles: ['bfar_admin', 'market_admin'] },
  { group: 'Operations', to: '/assessments', label: 'Freshness Assessments', icon: FiClipboard, roles: ['bfar_admin'] },
  { group: 'Operations', to: '/reports', label: 'Report Management', icon: FiFileText, roles: ['bfar_admin', 'market_admin'] },
  { group: 'Operations', to: '/inspectors', label: 'Inspectors', icon: FiUsers, roles: ['bfar_admin'] },
  { group: 'Operations', to: '/vendors', label: 'Vendors', icon: FiShoppingBag, roles: ['bfar_admin', 'market_admin'] },
  { group: 'Administration', to: '/audit-trail', label: 'Audit Trail', icon: FiList, roles: ['bfar_admin'] },
  { group: 'Administration', to: '/feedback', label: 'User Feedback', icon: FiMessageSquare, roles: ['bfar_admin', 'market_admin'] },
  { group: 'Administration', to: '/admins', label: 'Manage Admins', icon: FiShield, roles: ['bfar_admin'] },
  { group: 'Account', to: '/profile', label: 'Profile', icon: FiUser, roles: ['bfar_admin', 'market_admin'] },
]
const NAV_GROUPS = ['Workspace', 'Operations', 'Administration', 'Account']

export default function Sidebar({ collapsed, mobileOpen, onMobileClose, onLogout, role, user }) {
  const visibleItems = NAV_ITEMS.filter((item) => item.roles.includes(role) && (role !== 'bfar_admin' || item.to !== '/vendors') && (role !== 'market_admin' || ['/dashboard', '/reports', '/vendors', '/profile'].includes(item.to))).map((item) =>
    role === 'market_admin' && item.to === '/reports' ? { ...item, label: 'Escalated Reports' } : item,
  )

  return (
    <>
      {mobileOpen && <button className="sidebar-scrim" onClick={onMobileClose} aria-label="Close navigation overlay" />}

      <aside
        id="admin-sidebar"
        aria-label="Administration sidebar"
        className={`sidebar ${collapsed ? 'sidebar--collapsed' : ''} ${
          mobileOpen ? 'sidebar--mobile-open' : ''
        }`}
      >
        <div className="sidebar__brand">
          <Logo className={`sidebar__logo ${collapsed ? 'sidebar__logo--collapsed' : ''}`.trim()} />
          <button className="sidebar__close" onClick={onMobileClose} aria-label="Close navigation"><FiX size={18} aria-hidden="true" /></button>
        </div>

        <nav className="sidebar__nav" aria-label="Main navigation">
          {NAV_GROUPS.map((group) => {
            const items = visibleItems.filter((item) => item.group === group)
            if (!items.length) return null
            return (
              <div key={group} className="sidebar__nav-group">
                {!collapsed && <p className="sidebar__section-label">{group}</p>}
                <ul aria-label={group}>
                  {items.map(({ to, label, icon: Icon }) => (
                    <li key={to}>
                      <NavLink
                        to={to}
                        className={({ isActive }) =>
                          `sidebar__link ${isActive ? 'sidebar__link--active' : ''}`
                        }
                        onClick={onMobileClose}
                        title={collapsed ? label : undefined}
                        aria-label={collapsed ? label : undefined}
                      >
                        <Icon size={18} className="sidebar__link-icon" aria-hidden="true" />
                        {!collapsed && <span>{label}</span>}
                      </NavLink>
                    </li>
                  ))}
                </ul>
              </div>
            )
          })}
        </nav>

        <div className="sidebar__footer">
          <div className="sidebar__account">
            <span className="sidebar__account-avatar" aria-hidden="true">{getAdminInitials(user)}</span>
            {!collapsed && (
              <span className="sidebar__account-copy">
                <strong>{role === 'bfar_admin' ? 'BFAR-NCR Admin' : 'LGU Admin'}</strong>
                <small>{user?.marketName || 'Pasig City'}</small>
              </span>
            )}
            <button className="sidebar__signout" onClick={onLogout} title="Sign out" aria-label="Sign out">
              <FiLogOut size={18} aria-hidden="true" />
            </button>
          </div>
        </div>
      </aside>
    </>
  )
}
