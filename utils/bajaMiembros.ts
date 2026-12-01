import { formatDateTimeHN } from './datetime'

export const LOGIN_BAJA = '/login?motivo=baja'
export const MENSAJE_CUENTA_DADA_DE_BAJA = 'Tu cuenta fue dada de baja. Contacta al administrador de tu clínica.'

export const ESTADOS_CITA_QUE_BLOQUEAN_BAJA = ['PENDING', 'CONFIRMED', 'WAITING', 'IN_PROGRESS', 'PENDING_REVIEW']
export const MAX_FECHAS_BAJA = 5

export function mensajeTrabajoPendiente(citas: number, solicitudes: number, fechas: string[]): string | null {
  if (!citas && !solicitudes) return null

  const cantidad = [
    citas ? (citas === 1 ? '1 cita futura activa' : `${citas} citas futuras activas`) : '',
    solicitudes ? (solicitudes === 1 ? '1 solicitud pendiente' : `${solicitudes} solicitudes pendientes`) : '',
  ].filter(Boolean).join(' y ')
  const detalle = [...new Set(fechas)].sort().slice(0, MAX_FECHAS_BAJA).map(formatDateTimeHN).join(' · ')
  // «p. m.» ya termina en punto: no se agrega otro.
  const proximas = detalle ? ` Fechas (hora de Honduras): ${detalle}${detalle.endsWith('.') ? '' : '.'}` : ''
  return `El miembro tiene ${cantidad}.${proximas} Reasigna o cancela las citas y resuelve las solicitudes pendientes antes de darlo de baja.`
}
