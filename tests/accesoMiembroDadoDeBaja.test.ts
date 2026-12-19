import { NextRequest } from 'next/server'
import { createClient as createAdminClient } from '@supabase/supabase-js'
import { beforeEach, expect, test, vi } from 'vitest'
import { POST } from '@/app/api/guardar/consulta/route'
import DocumentCodeGate from '@/app/components/DocumentCodeGate'
import ReporteOdontologicoPage from '@/app/consultations/[id]/print/plan-trabajo/page'
import PrintPrescriptionPage from '@/app/prescriptions/[id]/print/page'
import { loadPublicDocument } from '@/utils/publicDocument'
import { createClient } from '@/utils/supabase/server'

const clinicId = 'clinica-de-prueba'
const doctorId = 'medico-de-prueba'
const documentId = 'documento-de-prueba'
const code = 'DOC-PRUEBA'

vi.mock('@/utils/supabase/server', () => ({ createClient: vi.fn() }))
vi.mock('@supabase/supabase-js', () => ({ createClient: vi.fn() }))

beforeEach(() => vi.resetAllMocks())

function simularSesionVigente(perfil: { is_active: boolean; clinic_id: string } | null) {
  const single = vi.fn().mockResolvedValue({
    data: perfil,
    error: null,
  })
  const from = vi.fn().mockReturnValue({ select: () => ({ eq: () => ({ single }) }) })
  const getUser = vi.fn().mockResolvedValue({ data: { user: { id: doctorId } }, error: null })
  const rpc = vi.fn().mockResolvedValue({ data: true })
  vi.mocked(createClient).mockResolvedValue({ auth: { getUser }, from, rpc } as unknown as Awaited<ReturnType<typeof createClient>>)
  return { from, getUser, rpc }
}

test.each([
  { caso: 'perfil inactivo visible', perfil: { is_active: false, clinic_id: clinicId } },
  { caso: 'perfil oculto por RLS', perfil: null },
])('el POST de consulta rechaza al médico con sesión vigente ($caso)', async ({ perfil }) => {
  const { from, getUser } = simularSesionVigente(perfil)
  const body = new FormData()
  body.set('_patientId', 'paciente-de-prueba')
  const request = new NextRequest('http://localhost/api/guardar/consulta', { method: 'POST', body })

  const response = await POST(request)

  expect(response.status).toBe(200)
  expect(await response.json()).toEqual({ error: 'No autorizado. Solo los médicos pueden crear consultas.' })
  expect(getUser).toHaveBeenCalledOnce()
  expect(from.mock.calls).toEqual([['user_profiles']])
})

test('la receta privada termina en 404 si RLS oculta el perfil a la sesión vigente', async () => {
  const { from } = simularSesionVigente(null)

  await expect(PrintPrescriptionPage({ params: Promise.resolve({ id: documentId }) }))
    .rejects.toMatchObject({ digest: 'NEXT_HTTP_ERROR_FALLBACK;404' })
  expect(from.mock.calls).toEqual([['user_profiles']])
})

test('el reporte odontológico pide el código si la sesión vigente pertenece a un miembro dado de baja', async () => {
  const { from: fromSession, rpc } = simularSesionVigente(null)
  const document = {
    clinic_id: clinicId,
    doctor_id: doctorId,
    patient_id: 'paciente-de-prueba',
    verification_code: code,
    tipo: 'DENTAL',
  }
  const from = vi.fn((name: string) => ({
    select: () => ({
      eq: () => ({
        single: async () => ({ data: name === 'consultations' ? document : null }),
      }),
    }),
  }))
  vi.mocked(createAdminClient).mockReturnValue({ from } as unknown as ReturnType<typeof createAdminClient>)

  const page = await ReporteOdontologicoPage({ params: Promise.resolve({ id: documentId }) })

  expect(page.type).toBe(DocumentCodeGate)
  expect(page.props.basePath).toBe(`/consultations/${documentId}/print/plan-trabajo`)
  expect(rpc).toHaveBeenCalledWith('is_profile_deactivated')
  expect(from.mock.calls).toEqual([['consultations']])
  expect(fromSession.mock.calls).toEqual([['user_profiles']])
})

test.each(['consultations', 'lab_orders', 'study_requests'] as const)(
  'el impreso de %s requiere código público si la sesión vigente pertenece a un miembro dado de baja',
  async (table) => {
    const { rpc } = simularSesionVigente(null)
    const document = { clinic_id: clinicId, doctor_id: doctorId, patient_id: 'paciente-de-prueba', verification_code: code }
    const author = { first_name: 'Médico', is_active: false }
    const from = vi.fn((name: string) => ({
      select: () => ({
        eq: () => ({
          single: async () => ({ data: name === table ? document : name === 'user_profiles' ? author : {} }),
        }),
      }),
    }))
    vi.mocked(createAdminClient).mockReturnValue({ from } as unknown as ReturnType<typeof createAdminClient>)

    await expect(loadPublicDocument(table, documentId, undefined)).resolves.toEqual({ status: 'gate', hasError: false })
    expect(rpc).toHaveBeenCalledWith('is_profile_deactivated')
    expect(from.mock.calls).toEqual([[table]])
    await expect(loadPublicDocument(table, documentId, code)).resolves.toMatchObject({ status: 'ok', doctor: author })
  },
)
