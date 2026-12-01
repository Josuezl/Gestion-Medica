'use server'

import { createClient } from '@/utils/supabase/server'
import { redirect } from 'next/navigation'
import { MENSAJE_CUENTA_DADA_DE_BAJA } from '@/utils/bajaMiembros'

export async function login(formData: FormData) {
  const email = formData.get('email') as string
  const password = formData.get('password') as string
  const supabase = await createClient()

  const { error } = await supabase.auth.signInWithPassword({
    email,
    password,
  })

  if (error) {
    if (error.code === 'user_banned') return { error: MENSAJE_CUENTA_DADA_DE_BAJA }
    return { error: 'Credenciales inválidas. Por favor, verifica tu correo y contraseña.' }
  }

  const { data: deactivated } = await supabase.rpc('is_profile_deactivated')
  if (deactivated) {
    await supabase.auth.signOut({ scope: 'local' })
    return { error: MENSAJE_CUENTA_DADA_DE_BAJA }
  }

  redirect('/dashboard/select-location')
}

export async function logout() {
  const supabase = await createClient()
  await supabase.auth.signOut()
  redirect('/login')
}
