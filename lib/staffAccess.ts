export interface StaffProfile {
  role?: string | null
  role_type?: string | null
  name?: string | null
  email?: string | null
}

/** Staff CRM access. Client-portal accounts use role_type = 'client' and stay out. */
export function isStaffProfile(profile: StaffProfile | null | undefined): boolean {
  if (!profile) return false
  if (profile.role !== 'owner' && profile.role !== 'staff') return false
  if (profile.role_type && profile.role_type !== 'internal') return false
  return true
}

export function staffRole(profile: StaffProfile): 'owner' | 'staff' {
  return profile.role === 'owner' ? 'owner' : 'staff'
}
