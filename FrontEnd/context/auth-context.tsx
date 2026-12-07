"use client"

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react"
import { apiFetch, gravarToken, lerToken, mensagemDeErro } from "@/lib/api"

export type Role = "user" | "admin"

export interface Usuario {
  id: number
  nome: string
  email: string
  role: Role
}

// por que o login/cadastro falhou:
// - credenciais: e-mail ou senha inválidos (401)
// - dados: o que foi digitado não passou na validação, ou o e-mail já tem conta (400/409)
// - sistema: o servidor está fora do ar ou deu erro interno; não é culpa de quem digitou
export type TipoErroAuth = "credenciais" | "dados" | "sistema"

export interface ErroAuth {
  tipo: TipoErroAuth
  mensagem: string
}

type AuthContextType = {
  usuario: Usuario | null
  // true enquanto confere, ao abrir o site, se o token salvo ainda vale
  carregando: boolean
  isAdmin: boolean
  // devolvem o erro, ou null em caso de sucesso
  login: (email: string, senha: string) => Promise<ErroAuth | null>
  registrar: (nome: string, email: string, senha: string) => Promise<ErroAuth | null>
  logout: () => void
}

const ERRO_SISTEMA = "Erro no sistema. Tente novamente em instantes."
const ERRO_CONEXAO = "Não foi possível conectar ao servidor. Verifique sua internet ou tente novamente em instantes."

const AuthContext = createContext<AuthContextType | undefined>(undefined)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [usuario, setUsuario] = useState<Usuario | null>(null)
  const [carregando, setCarregando] = useState(true)

  // valida o token salvo (pode ter expirado ou a role pode ter mudado)
  useEffect(() => {
    if (!lerToken()) {
      setCarregando(false)
      return
    }
    apiFetch("/auth/me")
      .then(async (response) => {
        if (response.ok) setUsuario(await response.json())
        else if (response.status === 401) gravarToken(null)
      })
      .catch((error) => console.error("Erro ao validar login:", error))
      .finally(() => setCarregando(false))
  }, [])

  const entrar = useCallback(async (caminho: string, corpo: object, erroPadrao: string): Promise<ErroAuth | null> => {
    let response: Response
    try {
      response = await apiFetch(caminho, { method: "POST", body: JSON.stringify(corpo) })
    } catch (error) {
      // fetch só lança quando nem chegou resposta: servidor desligado, sem internet, CORS
      console.error("Erro de conexão no login/cadastro:", error)
      return { tipo: "sistema", mensagem: ERRO_CONEXAO }
    }

    if (response.status >= 500) {
      console.error(`Erro ${response.status} do servidor no login/cadastro`)
      return { tipo: "sistema", mensagem: await mensagemDeErro(response, ERRO_SISTEMA) }
    }
    if (response.status === 401) {
      return { tipo: "credenciais", mensagem: await mensagemDeErro(response, "E-mail ou senha inválidos") }
    }
    if (!response.ok) {
      return { tipo: "dados", mensagem: await mensagemDeErro(response, erroPadrao) }
    }

    try {
      const data: { token: string; usuario: Usuario } = await response.json()
      gravarToken(data.token)
      setUsuario(data.usuario)
      return null
    } catch (error) {
      console.error("Resposta inválida do servidor no login/cadastro:", error)
      return { tipo: "sistema", mensagem: ERRO_SISTEMA }
    }
  }, [])

  const login = useCallback(
    (email: string, senha: string) => entrar("/auth/login", { email, senha }, "Não foi possível entrar"),
    [entrar],
  )

  const registrar = useCallback(
    (nome: string, email: string, senha: string) =>
      entrar("/auth/registrar", { nome, email, senha }, "Não foi possível criar a conta"),
    [entrar],
  )

  const logout = useCallback(() => {
    gravarToken(null)
    setUsuario(null)
  }, [])

  return (
    <AuthContext.Provider
      value={{ usuario, carregando, isAdmin: usuario?.role === "admin", login, registrar, logout }}
    >
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth() {
  const context = useContext(AuthContext)
  if (context === undefined) {
    throw new Error("useAuth deve ser usado dentro de um AuthProvider")
  }
  return context
}
