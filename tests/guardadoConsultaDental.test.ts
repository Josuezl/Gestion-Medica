import { afterEach, expect, test, vi } from 'vitest'
import { guardarConsultaDental } from '@/utils/guardado/consulta-dental'
import { createClient } from '@/utils/supabase/server'
import { estadoVacio } from '@/utils/odontograma'

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('@/utils/auth-guard', () => ({
  getAuthContext: async () => ({ puedeRegistrarOdontologia: true, clinicId: 'clinica', user: { id: 'doctor' } }),
}))
vi.mock('@/utils/supabase/server', () => ({ createClient: vi.fn() }))

function contexto() {
  const formData = new FormData()
  formData.set('reason_for_visit', 'Control dental')
  formData.set('diagnosis', 'Caries')
  formData.set('treatment_plan', 'Restauración')

  const rpc = vi.fn().mockResolvedValue({ data: 'consulta', error: null })
  const maybeSingle = vi.fn().mockResolvedValue({ data: { verification_code: 'CON-123456' }, error: null })
  const eq = vi.fn().mockReturnValue({ maybeSingle })
  const select = vi.fn().mockReturnValue({ eq })
  const from = vi.fn().mockReturnValue({ select })
  vi.mocked(createClient).mockResolvedValue({ rpc, from } as unknown as Awaited<ReturnType<typeof createClient>>)

  return {
    guardar: () => guardarConsultaDental({
      patientId: 'paciente', appointmentId: null, medicines: [], denticion: 'PERMANENTE', estado: estadoVacio(),
    }, formData),
    rpc, from, select, eq, maybeSingle,
  }
}

afterEach(() => vi.restoreAllMocks())

test('devuelve el código de verificación de la consulta dental recién guardada', async () => {
  const { guardar, rpc, from, select, eq } = contexto()
  await expect(guardar()).resolves.toMatchObject({ success: true, consultationId: 'consulta', verificationCode: 'CON-123456' })
  expect(rpc).toHaveBeenCalledWith('guardar_consulta_dental', expect.any(Object))
  expect(from).toHaveBeenCalledWith('consultations')
  expect(select).toHaveBeenCalledWith('verification_code')
  expect(eq).toHaveBeenCalledWith('id', 'consulta')
})

test('confirma el guardado sin avisos si falla la lectura del código', async () => {
  const registro = vi.spyOn(console, 'error').mockImplementation(() => {})
  const { guardar, maybeSingle } = contexto()
  const error = { message: 'Error de prueba' }
  maybeSingle.mockResolvedValue({ data: null, error })

  await expect(guardar()).resolves.toMatchObject({ success: true, consultationId: 'consulta', verificationCode: null, warnings: [] })
  expect(registro).toHaveBeenCalledWith(expect.any(String), error)
})
