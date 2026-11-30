import type { SupabaseClient } from '@supabase/supabase-js'
import { afterEach, expect, test, vi } from 'vitest'
import { registrarOrdenLaboratorio } from '@/utils/guardado/laboratorio'

function contexto(raw: string | null) {
  const formData = new FormData()
  if (raw !== null) formData.set('lab_order', raw)
  const params = { clinicId: 'clinica', patientId: 'paciente', consultationId: 'consulta', doctorId: 'doctor', formData }
  const single = vi.fn().mockResolvedValue({ data: { id: 'orden' }, error: null })
  const select = vi.fn().mockReturnValue({ single })
  const insert = vi.fn().mockReturnValue({ select })
  const from = vi.fn().mockReturnValue({ insert })
  const supabase = { from } as unknown as SupabaseClient
  return { registrar: () => registrarOrdenLaboratorio(supabase, params), from, insert, select, single }
}

afterEach(() => vi.restoreAllMocks())

test.each([null, '', '{"tests":[],"otherTests":"  "}'])('omite el guardado para una orden vacía (%s)', async (raw) => {
  const { registrar, from } = contexto(raw)
  await expect(registrar()).resolves.toEqual({ labOrderId: null, warnings: [] })
  expect(from).not.toHaveBeenCalled()
})

test('registra los exámenes y vincula la orden a la consulta', async () => {
  const tests = [{ category: 'HEMATOLOGÍA', name: 'Hemograma completo' }]
  const { registrar, from, insert, select } = contexto(JSON.stringify({ tests, otherTests: '  Otro examen  ' }))
  await expect(registrar()).resolves.toEqual({ labOrderId: 'orden', warnings: [] })
  expect(from).toHaveBeenCalledWith('lab_orders')
  expect(insert).toHaveBeenCalledWith([{
    clinic_id: 'clinica', patient_id: 'paciente', consultation_id: 'consulta', doctor_id: 'doctor',
    tests, other_tests: 'Otro examen', verification_code: expect.stringMatching(/^LAB-/),
  }])
  expect(select).toHaveBeenCalledWith('id')
})

test('avisa si la orden no pudo registrarse', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  const { registrar, single } = contexto('{"otherTests":"Otro examen"}')
  single.mockResolvedValue({ data: null, error: { message: 'Error de prueba' } })
  await expect(registrar()).resolves.toEqual({
    labOrderId: null, warnings: ['La consulta se guardó, pero la orden de laboratorio no pudo registrarse.'],
  })
})

test('avisa si los datos de la orden son inválidos', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  const { registrar, from } = contexto('{')
  await expect(registrar()).resolves.toEqual({
    labOrderId: null, warnings: ['No se pudo procesar la orden de laboratorio (datos inválidos).'],
  })
  expect(from).not.toHaveBeenCalled()
})
