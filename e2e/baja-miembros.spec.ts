import { randomUUID } from 'node:crypto'
import type { Page } from '@playwright/test'
import { createClient } from '@supabase/supabase-js'
import { PASSWORD_E2E, SEDE_E2E, statusSupabaseLocal } from './entorno'
import { validarEntornoE2e } from './guardia-entorno'
import { test, expect } from './fixtures'
import { CLINICA_E2E, rest } from './rest'

async function iniciarSesion(page: Page, email: string) {
  await page.goto('/login')
  await page.getByPlaceholder('ejemplo@doctor.com').fill(email)
  await page.locator('input[type=password]').fill(PASSWORD_E2E)
  await page.getByRole('button', { name: 'Entrar al Sistema' }).click()
}

test('el admin puede dar de baja y reactivar a un médico después de cancelar su cita futura', async ({ comoAdmin, page, browser }, testInfo) => {
  const status = statusSupabaseLocal()
  validarEntornoE2e({ url: status.API_URL, serviceKey: status.SERVICE_ROLE_KEY })
  const supabase = createClient(status.API_URL, status.SERVICE_ROLE_KEY, {
    auth: { autoRefreshToken: false, persistSession: false },
  })
  const email = `baja-${randomUUID()}@e2e.test`
  const { data: usuario, error } = await supabase.auth.admin.createUser({
    email, password: PASSWORD_E2E, email_confirm: true,
  })
  if (error || !usuario.user) throw error ?? new Error('No se creó el usuario de prueba.')

  const doctorId = usuario.user.id
  const patientId = randomUUID()
  const appointmentId = randomUUID()
  const bookingToken = randomUUID()
  const abierta = await browser.newPage({ baseURL: testInfo.project.use.baseURL })
  try {
    const { error: profileError } = await supabase.from('user_profiles').upsert({
      id: doctorId, clinic_id: CLINICA_E2E, default_location_id: SEDE_E2E,
      first_name: 'Médico', last_name: 'Baja E2E', role: 'DOCTOR', is_org_admin: false,
    })
    if (profileError) throw profileError
    await rest('patients', { method: 'POST', body: JSON.stringify({
      id: patientId, clinic_id: CLINICA_E2E, location_id: SEDE_E2E,
      first_name: 'Paciente', last_name: 'Baja E2E', birth_date: '1990-05-01',
    }) })
    await rest('appointments', { method: 'POST', body: JSON.stringify({
      id: appointmentId, clinic_id: CLINICA_E2E, location_id: SEDE_E2E, doctor_id: doctorId,
      patient_id: patientId, status: 'CONFIRMED', scheduled_at: new Date(Date.now() + 86_400_000).toISOString(),
    }) })
    await rest('public_booking_links', { method: 'POST', body: JSON.stringify({
      token: bookingToken, clinic_id: CLINICA_E2E, location_id: SEDE_E2E, doctor_id: doctorId,
    }) })

    await iniciarSesion(abierta, email)
    await expect(abierta).toHaveURL(/\/dashboard/)
    await comoAdmin.goto('/dashboard/config')
    const activos = comoAdmin.locator('table[aria-label="Miembros Activos"]')
    const fila = activos.locator('tr').filter({ hasText: 'Médico Baja E2E' })
    const confirmarBaja = async () => {
      comoAdmin.once('dialog', (dialog) => void dialog.accept())
      await fila.getByRole('button', { name: 'Dar de baja', exact: true }).click()
    }
    await confirmarBaja()
    await expect(comoAdmin.getByRole('alert').filter({ hasText: 'El miembro tiene' })).toContainText('1 cita futura activa')
    await expect(comoAdmin.getByRole('alert').filter({ hasText: 'El miembro tiene' })).toContainText('Fechas (hora de Honduras)')

    await rest(`appointments?id=eq.${appointmentId}`, { method: 'PATCH', body: JSON.stringify({ status: 'CANCELLED' }) })
    await confirmarBaja()
    await expect(fila).toHaveCount(0)
    await comoAdmin.getByText(/^Miembros dados de baja \([1-9]\d*\)$/).click()
    const dadaDeBaja = comoAdmin.locator('details tr').filter({ hasText: 'Médico Baja E2E' })
    await expect(dadaDeBaja).toBeVisible()

    await abierta.goto('/dashboard')
    await expect(abierta).toHaveURL(/\/login\?motivo=baja/)
    await expect(abierta.getByText('Tu cuenta fue dada de baja.', { exact: false })).toBeVisible()
    await iniciarSesion(page, email)
    await expect(page.getByText('Tu cuenta fue dada de baja.', { exact: false })).toBeVisible()
    await expect(page).toHaveURL(/\/login/)
    await page.goto(`/agendar/${bookingToken}`)
    await expect(page.getByRole('heading', { name: 'Enlace no disponible' })).toBeVisible()

    await dadaDeBaja.getByRole('button', { name: 'Reactivar', exact: true }).click()
    await expect(fila).toBeVisible()
    await expect(dadaDeBaja).toHaveCount(0)
    await iniciarSesion(page, email)
    await expect(page).toHaveURL(/\/dashboard/)
  } finally {
    await abierta.close()
    await rest(`appointments?id=eq.${appointmentId}`, { method: 'DELETE' })
    await rest(`patients?id=eq.${patientId}`, { method: 'DELETE' })
    const { error: deleteError } = await supabase.auth.admin.deleteUser(doctorId)
    if (deleteError) throw deleteError
  }
})
