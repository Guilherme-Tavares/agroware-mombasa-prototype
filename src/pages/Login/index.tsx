import { useState, useRef } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { motion } from 'framer-motion'
import { Wifi, WifiOff, ChevronRight, UserRound, Database } from 'lucide-react'

import { useAuthStore } from '@/store/useAuthStore'
import { useFarmStore } from '@/store/useFarmStore'
import { useUIStore } from '@/store/useUIStore'
import AgrowareLogo from '@/assets/logo/AgrowareLogo.tsx'
import sceneImg from '@/assets/illustrations/mombasa-scene.png'
import Button from '@/components/ui/Button.tsx'

// Entrada do aplicativo no modo local (escopo §6.5). Sem conta no dispositivo,
// registra a conta local (só o nome); com conta, entra com ela. O modo online
// (e-mail e senha) aparece desativado, com o aviso padrão.

export default function Login() {
  const navigate = useNavigate()
  const login = useAuthStore((s) => s.login)
  const localUser = useFarmStore((s) => s.user)
  const registerLocalUser = useFarmStore((s) => s.registerLocalUser)
  const setSidebarOpen = useUIStore((s) => s.setSidebarOpen)
  const [loading, setLoading] = useState(false)

  // Campo "Seu nome" NÃO-controlado (via ref): o teclado capitaliza em inputs
  // HTML puros, mas não no input controlado pelo React (o React reescreve o
  // `value` e isso suprime a capitalização automática no Samsung Internet).
  // Lemos o valor no envio.
  const nameRef = useRef<HTMLInputElement>(null)

  function enter() {
    login()
    setSidebarOpen(false)
    // Sem propriedade, a guarda de rotas leva ao cadastro da primeira.
    navigate('/', { replace: true })
  }

  function handleRegister() {
    const nameValue = (nameRef.current?.value ?? '').trim()
    if (!nameValue) { nameRef.current?.focus(); return }
    setLoading(true)
    registerLocalUser(nameValue)
    enter()
  }

  return (
    <div className="min-h-svh flex">
      {/* ── Left panel — illustration (desktop only) ───────────────────────── */}
      {/* A marca "Agroware Mombasa" já vem embutida na imagem, então não há
          overlay de logo/tagline aqui (evita duplicar a marca). */}
      <div className="hidden lg:flex lg:w-[60%] relative overflow-hidden">
        <img
          src={sceneImg}
          alt="Paisagem pecuária ao entardecer com bovinos pastando"
          // object-left-bottom: ancora o recorte no canto inferior-esquerdo, onde
          // está a marca "Agroware Mombasa" embutida — assim ela nunca é cortada.
          className="absolute inset-0 w-full h-full object-cover object-left-bottom"
        />
      </div>

      {/* ── Right panel — form ─────────────────────────────────────────────── */}
      <div className="flex-1 flex items-center justify-center p-6 bg-white">
        <motion.div
          initial={{ opacity: 0, y: 24 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.45, ease: [0, 0, 0.2, 1] }}
          className="w-full max-w-sm space-y-8"
        >
          {/* Logo (visible on mobile where illustration is hidden) */}
          <div className="flex flex-col items-center gap-3 lg:items-start">
            <AgrowareLogo size={36} variant="mark" />
            <div className="w-full">
              <h1 className="text-h1 text-gray-900 leading-tight text-center lg:text-left">Bem-vindo ao Agroware</h1>
              <p className="text-[32px] font-bold tracking-tight text-primary leading-tight text-center lg:text-left mt-0.5">Mombasa</p>
            </div>
          </div>

          {/* Modo online: visível, porém desativado no modo local. */}
          <div className="flex rounded-lg bg-gray-100 p-1 gap-1">
            <button
              type="button"
              disabled
              aria-disabled="true"
              title="Disponível no modo online"
              className="flex-1 flex items-center justify-center gap-1 py-2 rounded-md text-button text-gray-300 cursor-not-allowed opacity-60"
            >
              <Wifi size={14} />
              E-mail
              <span className="text-[9px] font-medium uppercase tracking-wide bg-gray-200 text-gray-500 px-1.5 py-0.5 rounded">
                Online
              </span>
            </button>
            <span className="flex-1 flex items-center justify-center gap-1 py-2 rounded-md text-button bg-white text-gray-900 shadow-sm">
              <WifiOff size={14} />
              Conta local
            </span>
          </div>

          {localUser ? (
            <div className="space-y-5">
              <div className="flex items-center gap-3 rounded-lg bg-gray-50 border border-gray-200 px-4 py-3">
                <span className="w-10 h-10 rounded-full bg-primary text-white flex items-center justify-center shrink-0">
                  <UserRound size={18} />
                </span>
                <div className="min-w-0">
                  <p className="text-body font-medium text-gray-900 truncate">{localUser.name}</p>
                  <p className="text-caption text-gray-400">Conta local deste dispositivo</p>
                </div>
              </div>
              <Button
                type="button"
                onClick={enter}
                variant="primary"
                fullWidth
                icon={<ChevronRight size={16} />}
                iconPosition="right"
              >
                Entrar
              </Button>
            </div>
          ) : (
            // SEM <form> de propósito: no Samsung Internet um <input> dentro de
            // <form> não dispara a capitalização do teclado. O envio é pelo botão
            // e pela tecla Enter, com validação em JS.
            <div className="space-y-5">
              <div className="rounded-lg bg-gray-50 border border-gray-200 px-4 py-3">
                <p className="text-caption text-gray-500">
                  Crie sua conta local para começar. Seus dados ficam apenas neste dispositivo.
                </p>
              </div>
              {/* Input puro com label fixo (sem o label flutuante do componente
                  Input, que depende de placeholder): mantém a capitalização. */}
              <div className="flex flex-col gap-1.5">
                <label htmlFor="login-name" className="text-xs font-medium text-primary">
                  Seu nome <span className="text-alert">*</span>
                </label>
                <input
                  id="login-name"
                  name="nome"
                  ref={nameRef}
                  type="text"
                  autoComplete="name"
                  required
                  onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); handleRegister() } }}
                  className="block w-full rounded-input border border-gray-200 bg-white text-body text-gray-900 py-3 px-4 outline-none transition-all duration-150 focus:border-primary focus:ring-1 focus:ring-primary"
                />
              </div>
              <Button
                type="button"
                onClick={handleRegister}
                variant="primary"
                fullWidth
                loading={loading}
                icon={<ChevronRight size={16} />}
                iconPosition="right"
              >
                Criar conta e começar
              </Button>
            </div>
          )}

          <Link to="/database" className="mt-6 flex items-center justify-center gap-1.5 text-caption text-gray-500 hover:text-primary">
            <Database size={13} /> Diagrama entidade-relacionamento do banco de dados
          </Link>
        </motion.div>
      </div>
    </div>
  )
}
