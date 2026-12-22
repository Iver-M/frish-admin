export function getAdminInitials(user) {
  const name = user?.name || user?.displayName || ''
  return name.trim().split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0].toUpperCase()).join('') || 'AD'
}
