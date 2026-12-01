import { cache } from 'react'
import { createClient } from '@/utils/supabase/server'

/** Perfil del usuario autenticado con los campos que consumen layout, páginas y greeting. */
export interface SessionProfile {
  id: string
  clinic_id: string | null
  first_name: string | null
  last_name: string | null
  role: string | null
  is_org_admin: boolean | null
  is_active: boolean
  is_dentist: boolean
  specialty: string | null
  gender: string | null
  clinic_name: string | null
  odontologia_habilitada: boolean
  show_record_number: boolean
}

/**
 * Sesión + perfil del usuario, memoizados POR REQUEST con React.cache() (P1-2 de
 * revision_tecnica_2026-07-05.md). Antes, middleware aparte, cada render del dashboard
 * repetía getUser() (roundtrip al Auth server de Supabase) y el select de user_profiles
 * en layout, página y greeting: ahora esos tres comparten una sola llamada de cada una.
 *
 * Solo para el árbol de render (layouts/páginas RSC). Las server actions siguen validando
 * por su cuenta: son requests distintos y la validación de autorización debe ser local.
 */
export const getSessionProfile = cache(async () => {
  const supabase = await createClient()

  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return null

  const { data } = await supabase
    .from('user_profiles')
    .select('id, clinic_id, first_name, last_name, role, is_org_admin, is_active, activation_change_started_at, is_dentist, specialty, gender, clinics(name, odontologia_habilitada, show_record_number)')
    .eq('id', user.id)
    .single()

  if (data?.is_active === false || data?.activation_change_started_at) {
    return { user, profile: null, deactivated: true }
  }
  if (!data) {
    const { data: deactivated } = await supabase.rpc('is_profile_deactivated')
    return { user, profile: null, deactivated: deactivated === true }
  }

  // Join a-uno con clinics (la inferencia del cliente lo reporta como arreglo).
  const clinicRef = data.clinics as unknown as {
    name: string | null
    odontologia_habilitada: boolean | null
    show_record_number: boolean | null
  } | null
  const profile: SessionProfile = {
    id: data.id,
    clinic_id: data.clinic_id,
    first_name: data.first_name,
    last_name: data.last_name,
    role: data.role,
    is_org_admin: data.is_org_admin,
    is_active: data.is_active,
    is_dentist: data.is_dentist === true,
    specialty: data.specialty,
    gender: data.gender,
    clinic_name: clinicRef?.name ?? null,
    odontologia_habilitada: clinicRef?.odontologia_habilitada === true,
    show_record_number: clinicRef?.show_record_number === true,
  }
  return { user, profile, deactivated: false }
})
