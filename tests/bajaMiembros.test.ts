import { expect, test } from 'vitest'
import { mensajeTrabajoPendiente } from '@/utils/bajaMiembros'
import { formatDateTimeHN } from '@/utils/datetime'

test('permite la baja si no hay citas ni solicitudes pendientes', () => {
  expect(mensajeTrabajoPendiente(0, 0, [])).toBeNull()
})

test('muestra el número de citas y solicitudes con fechas en hora de Honduras', () => {
  const date = '2026-12-02T00:30:00Z'
  const mensaje = mensajeTrabajoPendiente(2, 1, [date])
  expect(mensaje).toContain('2 citas futuras activas y 1 solicitud pendiente')
  expect(mensaje).toContain(`Fechas (hora de Honduras): ${formatDateTimeHN(date)}`)
  expect(mensaje).toContain('01/12/2026')
  expect(mensaje).toContain('Reasigna o cancela')
})

test('muestra hasta cinco fechas distintas y conserva el total de pendientes', () => {
  const fechas = Array.from({ length: 6 }, (_, i) => `2026-12-0${i + 1}T16:30:00Z`)
  const mensaje = mensajeTrabajoPendiente(0, 7, [...fechas.slice().reverse(), fechas[0]])
  expect(mensaje).toContain('7 solicitudes pendientes')
  expect(mensaje?.match(/16:30|10:30/g)).toHaveLength(5)
  expect(mensaje).not.toContain('06/12/2026')
})
