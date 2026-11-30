import type { SupabaseClient } from '@supabase/supabase-js'
import { generateVerificationCode } from '@/utils/verification-code'

/** Registra la orden si se seleccionaron exámenes o se indicó alguno en texto libre. */
export async function registrarOrdenLaboratorio(
  supabase: SupabaseClient,
  { clinicId, patientId, consultationId, doctorId, formData }: {
    clinicId: string; patientId: string; consultationId: string; doctorId: string; formData: FormData
  },
): Promise<{ labOrderId: string | null; warnings: string[] }> {
  const warnings: string[] = []
  let labOrderId: string | null = null
  try {
    const raw = formData.get('lab_order')
    if (typeof raw === 'string' && raw) {
      const parsed = JSON.parse(raw) as { tests?: { category: string; name: string }[]; otherTests?: string }
      const tests = Array.isArray(parsed?.tests) ? parsed.tests : []
      const otherTests = (parsed?.otherTests || '').trim()
      if (tests.length > 0 || otherTests) {
        const labVerificationCode = generateVerificationCode('LAB')
        const { data: labOrder, error: labErr } = await supabase
          .from('lab_orders')
          .insert([{
            clinic_id: clinicId,
            patient_id: patientId,
            consultation_id: consultationId,
            doctor_id: doctorId,
            tests,
            other_tests: otherTests || null,
            verification_code: labVerificationCode,
          }])
          .select('id')
          .single()
        if (labErr) {
          console.error('Error al insertar orden de laboratorio:', labErr)
          warnings.push('La consulta se guardó, pero la orden de laboratorio no pudo registrarse.')
        } else {
          labOrderId = labOrder.id
        }
      }
    }
  } catch (e) {
    console.error('Orden de laboratorio: lab_order inválido', e)
    warnings.push('No se pudo procesar la orden de laboratorio (datos inválidos).')
  }

  return { labOrderId, warnings }
}
