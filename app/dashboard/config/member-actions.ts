'use server'

import { revalidatePath } from 'next/cache'
import { requireOrgAdmin } from '@/utils/auth-guard'
import { ESTADOS_CITA_QUE_BLOQUEAN_BAJA, MAX_FECHAS_BAJA, mensajeTrabajoPendiente } from '@/utils/bajaMiembros'
import { createAdminClient } from '@/utils/supabase/admin'
import { safeErrorMessage } from '@/utils/errors'

const ACCESS_ERROR = 'No tienes permiso para cambiar el estado de este miembro.'
// Una petición que se interrumpe puede retomarse después de que expire su turno.
const CHANGE_TIMEOUT_MS = 5 * 60 * 1000
const CHANGE_PENDING = 'Ya se está cambiando el estado de este miembro. Si no se completa, inténtalo de nuevo en cinco minutos.'
const CAPACITY_ERROR = 'No hay licencias disponibles para reactivar a este miembro.'

async function obtenerMiembro(memberId: string) {
  const ctx = await requireOrgAdmin()
  if (!ctx || ctx.user.id === memberId) return null

  const admin = createAdminClient()
  const { data: member } = await admin.from('user_profiles')
    .select('is_active, activation_change_started_at, role, is_org_admin')
    .eq('id', memberId).eq('clinic_id', ctx.clinicId).maybeSingle()
  if (!member || member.role === 'ADMIN' || member.is_org_admin) return null

  return { ctx, admin, member }
}

type AdminClient = ReturnType<typeof createAdminClient>

function miembroEditable(admin: AdminClient, memberId: string, clinicId: string, values: {
  is_active?: boolean
  deactivated_at?: string | null
  deactivated_by?: string | null
  activation_change_started_at: string | null
}) {
  return admin.from('user_profiles').update(values).eq('id', memberId).eq('clinic_id', clinicId)
    .neq('role', 'ADMIN').or('is_org_admin.is.null,is_org_admin.eq.false')
}

async function trabajoPendiente(admin: AdminClient, clinicId: string, memberId: string) {
  const [citas, solicitudes] = await Promise.all([
    admin.from('appointments').select('scheduled_at', { count: 'exact' })
      .eq('clinic_id', clinicId).eq('doctor_id', memberId).gte('scheduled_at', new Date().toISOString())
      .in('status', ESTADOS_CITA_QUE_BLOQUEAN_BAJA).order('scheduled_at').limit(MAX_FECHAS_BAJA),
    admin.from('booking_requests').select('requested_at', { count: 'exact' })
      .eq('clinic_id', clinicId).eq('doctor_id', memberId).eq('status', 'PENDING')
      .order('requested_at').limit(MAX_FECHAS_BAJA),
  ])
  const error = citas.error ?? solicitudes.error
  if (error) return safeErrorMessage('No se pudo verificar si el miembro tiene citas o solicitudes pendientes.', 'bajaMiembro', error)

  return mensajeTrabajoPendiente(citas.count ?? 0, solicitudes.count ?? 0, [
    ...(citas.data ?? []).map(({ scheduled_at }) => scheduled_at),
    ...(solicitudes.data ?? []).map(({ requested_at }) => requested_at),
  ])
}

function revalidarEquipo() {
  revalidatePath('/dashboard/config')
  revalidatePath('/dashboard')
  revalidatePath('/dashboard/agenda-publica')
  revalidatePath('/agendar/[token]', 'page')
  revalidatePath('/superadmin')
}

async function cambiarEstado(memberId: string, activate: boolean) {
  const result = await obtenerMiembro(memberId)
  if (!result) return { error: ACCESS_ERROR }
  const { admin, member, ctx } = result
  const startedAt = member.activation_change_started_at
  const timestamp = new Date()

  if (startedAt && (member.is_active !== activate || timestamp.getTime() - Date.parse(startedAt) < CHANGE_TIMEOUT_MS)) {
    return { error: CHANGE_PENDING }
  }
  if (!startedAt && member.is_active === activate) {
    return { error: activate ? 'Este miembro ya está activo.' : 'Este miembro ya está dado de baja.' }
  }
  if (!activate && !startedAt) {
    const pending = await trabajoPendiente(admin, ctx.clinicId, memberId)
    if (pending) return { error: pending }
  }

  const stamp = timestamp.toISOString()
  const changeError = activate ? 'No se pudo reactivar al miembro.' : 'No se pudo dar de baja al miembro.'
  const begin = miembroEditable(admin, memberId, ctx.clinicId, {
    ...(!startedAt && {
      is_active: activate,
      ...(!activate && { deactivated_at: stamp, deactivated_by: ctx.user.id }),
    }),
    activation_change_started_at: stamp,
  }).eq('is_active', member.is_active)
  const { data: updated, error } = await (startedAt
    ? begin.eq('activation_change_started_at', startedAt)
    : begin.is('activation_change_started_at', null)).select('id').maybeSingle()

  if (error?.message === 'MEMBER_HAS_PENDING_WORK') {
    const pending = await trabajoPendiente(admin, ctx.clinicId, memberId)
    return { error: pending ?? 'El miembro tiene trabajo pendiente. Revisa las citas y solicitudes e intenta de nuevo.' }
  }
  if (activate && error?.message.startsWith('Límite de ')) return { error: CAPACITY_ERROR }
  if (error) return { error: safeErrorMessage(changeError, 'cambiarEstadoMiembro', error) }
  if (!updated) return { error: CHANGE_PENDING }

  const { error: authError } = await admin.auth.admin.updateUserById(memberId, {
    ban_duration: activate ? 'none' : '876000h',
  }).catch((error: unknown) => ({ error }))

  // Si se perdió la respuesta de Auth, confirma si aplicó el cambio antes de revertir el perfil.
  let authApplied = !authError
  if (authError) {
    const user = await admin.auth.admin.getUserById(memberId).catch(() => null)
    const authUser = user?.data.user
    if (!authUser && user?.error?.code !== 'user_not_found') {
      revalidarEquipo()
      return { error: safeErrorMessage(
        'No se pudo comprobar el cambio de acceso. Inténtalo de nuevo en cinco minutos.',
        'verificarAccesoMiembro', authError,
      ) }
    }
    if (authUser) {
      const banned = !!authUser.banned_until && Date.parse(authUser.banned_until) > Date.now()
      authApplied = banned === !activate
    }
  }

  const isActive = authApplied ? activate : !activate
  const { data: finished, error: finishError } = await miembroEditable(admin, memberId, ctx.clinicId, {
    ...(!authApplied && { is_active: !activate }),
    ...(isActive && { deactivated_at: null, deactivated_by: null }),
    activation_change_started_at: null,
  }).eq('is_active', activate).eq('activation_change_started_at', stamp).select('id').maybeSingle()
  revalidarEquipo()
  if (finishError || !finished) {
    return { error: safeErrorMessage(
      'No se pudo finalizar el cambio de acceso. Inténtalo de nuevo en cinco minutos.',
      'finalizarEstadoMiembro', finishError,
    ) }
  }
  if (!authApplied) {
    const message = activate
      ? 'No se pudo desbloquear la cuenta. El miembro sigue dado de baja.'
      : 'No se pudo bloquear la cuenta. Se conservó el acceso del miembro.'
    return { error: safeErrorMessage(message, 'actualizarAccesoMiembro', authError) }
  }
  return { success: true }
}

export async function deactivateTeamMember(memberId: string) {
  return cambiarEstado(memberId, false)
}

export async function reactivateTeamMember(memberId: string) {
  return cambiarEstado(memberId, true)
}
