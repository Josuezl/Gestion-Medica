'use server'

import { createClient } from '@/utils/supabase/server'
import { User } from '@supabase/supabase-js'
import { puedeRegistrarOdontologia } from '@/utils/permissions'

/** Fila de user_profiles con el join de clinics usado por el guard (solo columnas consumidas). */
export interface AuthProfile {
  id: string
  clinic_id: string
  first_name: string
  last_name: string
  role: string
  is_org_admin: boolean | null
  is_active: boolean
  activation_change_started_at?: string | null
  is_dentist: boolean | null
  clinics: { name: string | null; plan_code: string | null; odontologia_habilitada: boolean } | null
}

export interface AuthContext {
  user: User
  profile: AuthProfile
  clinicId: string
  clinicName: string
  role: 'ADMIN' | 'DOCTOR' | 'ASSISTANT' | 'NURSE'
  isOrgAdmin: boolean
  odontologiaHabilitada: boolean
  isDentist: boolean
  /** Odontólogo o administrador, con licencia: puede guardar consultas dentales. */
  puedeRegistrarOdontologia: boolean
  planCode: string
}

export async function getAuthContext(): Promise<AuthContext | null> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return null

  const { data, error } = await supabase
    .from('user_profiles')
    .select('*, clinics(name, plan_code, odontologia_habilitada)')
    .eq('id', user.id)
    .single()

  if (error || !data) {
    console.log('[auth-guard] Error getting profile:', error)
    return null
  }

  const profile = data as AuthProfile
  if (profile.is_active === false || profile.activation_change_started_at) return null
  const odontologiaHabilitada = profile.clinics?.odontologia_habilitada === true
  return {
    user,
    profile,
    clinicId: profile.clinic_id,
    clinicName: profile.clinics?.name || '',
    role: profile.role as AuthContext['role'],
    isOrgAdmin: !!profile.is_org_admin,
    odontologiaHabilitada,
    isDentist: odontologiaHabilitada && profile.is_dentist === true,
    puedeRegistrarOdontologia: puedeRegistrarOdontologia({
      odontologia_habilitada: odontologiaHabilitada, is_dentist: profile.is_dentist,
      is_org_admin: profile.is_org_admin, role: profile.role,
    }),
    planCode: profile.clinics?.plan_code || 'SOLO_MEDICO',
  }
}

export async function requireRole(allowedRoles: string[]): Promise<AuthContext | null> {
  const ctx = await getAuthContext()
  if (!ctx) return null
  const userRole = (ctx.role || '').toUpperCase().trim()
  const upperAllowedRoles = allowedRoles.map(r => r.toUpperCase().trim())
  
  if (!upperAllowedRoles.includes(userRole)) {
    console.log(`[auth-guard] Role mismatch: User has '${ctx.role}', allowed: ${allowedRoles.join(', ')}`)
    return null
  }
  return ctx
}
export async function requireOrgAdmin(): Promise<AuthContext | null> {
  const ctx = await getAuthContext()
  if (!ctx || !ctx.isOrgAdmin) return null
  return ctx
}
