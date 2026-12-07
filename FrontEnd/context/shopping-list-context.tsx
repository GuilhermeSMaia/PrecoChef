"use client"

import { createContext, useContext, useState, useEffect, useRef, type ReactNode } from "react"
import { usePathname, useRouter } from "next/navigation"
import { CheckCircle2 } from "lucide-react"
import { useToast } from "@/components/ui/use-toast"
import { useAuth } from "@/context/auth-context"
import { apiFetch, mensagemDeErro } from "@/lib/api"
import type { ShoppingItem, Produto, Preco, Mercado } from "@/lib/types"

// espera o usuário parar de mexer antes de gravar, para não mandar um PUT a cada clique no "+"
const ESPERA_SALVAR_MS = 600

// resposta de GET/PUT /lista, POST /lista/finalizar e POST /lista/refazer
interface ListaSalva {
  itens: ShoppingItem[]
  atualizadaEm: string | null
  temUltimaFinalizada: boolean
  finalizadaEm: string | null
}

type ShoppingListContextType = {
  items: ShoppingItem[]
  // true depois de buscar a lista do usuário logado (ou quando não há ninguém logado)
  carregado: boolean
  erroCarregar: string | null
  recarregar: () => void
  salvando: boolean
  salvaEm: string | null
  temUltimaFinalizada: boolean
  addItem: (produto: Produto, preco: Preco, mercado: Mercado) => void
  removeItem: (productId: string, marketId: string) => void
  updateQuantity: (productId: string, marketId: string, quantity: number) => void
  clearList: () => void
  // guardam no servidor e trocam a lista atual; lançam erro com a mensagem para o usuário
  finalizar: () => Promise<void>
  refazerUltima: () => Promise<void>
  getTotalByMarket: () => { [key: string]: { mercado: Mercado; total: number } }
  getTotalSavings: () => number
  getTotalItems: () => number
  getTotalValue: () => number
}

const ShoppingListContext = createContext<ShoppingListContextType | undefined>(undefined)

export function ShoppingListProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ShoppingItem[]>([])
  const [carregado, setCarregado] = useState(false)
  const [erroCarregar, setErroCarregar] = useState<string | null>(null)
  const [tentativa, setTentativa] = useState(0)
  const [salvando, setSalvando] = useState(false)
  const [salvaEm, setSalvaEm] = useState<string | null>(null)
  const [temUltimaFinalizada, setTemUltimaFinalizada] = useState(false)
  const { toast } = useToast()
  const router = useRouter()
  const pathname = usePathname()
  const { usuario, carregando: carregandoAuth } = useAuth()
  const usuarioId = usuario?.id ?? null

  // estado mais recente, para o salvamento agendado não gravar uma versão velha
  const estado = useRef({ items, usuarioId })
  estado.current = { items, usuarioId }
  // true quando o usuário mudou algo que ainda não foi agendado para salvar
  const pendente = useRef(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  // os PUTs vão um de cada vez, para uma resposta atrasada não gravar por cima de uma mais nova
  const fila = useRef<Promise<void>>(Promise.resolve())
  const ultimoSalvamento = useRef(0)

  const aplicar = (lista: ListaSalva) => {
    setItems(Array.isArray(lista.itens) ? lista.itens : [])
    setSalvaEm(lista.atualizadaEm)
    setTemUltimaFinalizada(lista.temUltimaFinalizada)
  }

  const cancelarSalvamento = () => {
    if (timer.current) clearTimeout(timer.current)
    timer.current = null
    pendente.current = false
  }

  const salvarNoServidor = () => {
    const { items: itens, usuarioId: dono } = estado.current
    if (dono === null) return
    const numero = ++ultimoSalvamento.current
    setSalvando(true)

    fila.current = fila.current.then(async () => {
      try {
        const response = await apiFetch("/lista", { method: "PUT", body: JSON.stringify({ itens }) })
        if (!response.ok) throw new Error(await mensagemDeErro(response, "Não foi possível salvar a lista"))
        const lista: ListaSalva = await response.json()
        // a conta pode ter sido trocada enquanto a requisição estava no ar
        if (estado.current.usuarioId === dono) setSalvaEm(lista.atualizadaEm)
      } catch (error) {
        if (estado.current.usuarioId === dono) {
          toast({
            title: "Erro ao salvar a lista",
            description: error instanceof Error ? error.message : "Tente novamente.",
            variant: "destructive",
          })
        }
      } finally {
        if (numero === ultimoSalvamento.current) setSalvando(false)
      }
    })
  }

  // a lista não fica mais no navegador: apaga o que versões antigas do site deixaram lá
  useEffect(() => {
    try {
      localStorage.removeItem("shoppingList")
      localStorage.removeItem("shoppingListName")
    } catch {}
  }, [])

  // ao entrar, sair ou trocar de conta, a lista passa a ser a do usuário logado
  useEffect(() => {
    if (carregandoAuth) return

    cancelarSalvamento()
    setItems([])
    setSalvaEm(null)
    setTemUltimaFinalizada(false)
    setErroCarregar(null)

    if (usuarioId === null) {
      setCarregado(true)
      return
    }

    setCarregado(false)
    let cancelado = false
    apiFetch("/lista")
      .then(async (response) => {
        if (!response.ok) throw new Error(await mensagemDeErro(response, "Não foi possível carregar sua lista"))
        const lista: ListaSalva = await response.json()
        if (cancelado) return
        aplicar(lista)
        setCarregado(true)
      })
      .catch((error) => {
        if (cancelado) return
        console.error("Erro ao carregar lista de compras:", error)
        // fica sem "carregado" para não gravar uma lista vazia por cima da que está no servidor
        setErroCarregar(error instanceof Error ? error.message : "Não foi possível carregar sua lista")
      })

    return () => {
      cancelado = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [usuarioId, carregandoAuth, tentativa])

  // salvamento automático depois de cada alteração feita pelo usuário
  useEffect(() => {
    if (!pendente.current) return
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => {
      timer.current = null
      pendente.current = false
      salvarNoServidor()
    }, ESPERA_SALVAR_MS)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items])

  // fechou a aba com uma alteração ainda esperando: grava na hora (keepalive termina a requisição mesmo com a página fechada)
  useEffect(() => {
    const aoSair = () => {
      if (!timer.current || estado.current.usuarioId === null) return
      cancelarSalvamento()
      apiFetch("/lista", {
        method: "PUT",
        keepalive: true,
        body: JSON.stringify({ itens: estado.current.items }),
      }).catch(() => {})
    }
    window.addEventListener("pagehide", aoSair)
    return () => window.removeEventListener("pagehide", aoSair)
  }, [])

  // a lista só existe para quem está logado; devolve false (e avisa) quando ainda não dá para mexer nela
  const podeAlterar = () => {
    if (carregandoAuth) return false
    if (usuarioId === null) {
      toast({ title: "Entre na sua conta", description: "Sua lista de compras fica salva na sua conta." })
      router.push(`/login?redirect=${encodeURIComponent(pathname || "/")}&motivo=lista`)
      return false
    }
    if (!carregado) {
      toast({ title: "Carregando sua lista", description: "Tente novamente em instantes." })
      return false
    }
    return true
  }

  const addItem = (produto: Produto, preco: Preco, mercado: Mercado) => {
    if (!podeAlterar()) return
    const existente = items.find((item) => item.produto.id === produto.id && item.mercado.id === mercado.id)

    // aviso pequeno de sucesso no canto inferior direito
    // o título do toast só aceita texto, por isso o ícone vai na descrição
    toast({
      description: (
        <span className="flex items-start gap-2">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[hsl(var(--best-price))]" />
          <span>
            <span className="block font-semibold">
              {existente ? `Quantidade: ${existente.quantidade + 1}` : "Adicionado à lista"}
            </span>
            {produto.produtoname} • {mercado.nome}
          </span>
        </span>
      ),
      duration: 2500,
      className: "p-3 pr-8 border-l-4 border-l-[hsl(var(--best-price))]",
    })

    pendente.current = true
    // o updater precisa ser puro (o StrictMode o executa duas vezes): nada de toast nem de mutar o item aqui
    setItems((currentItems) => {
      const jaExiste = currentItems.some((item) => item.produto.id === produto.id && item.mercado.id === mercado.id)
      if (jaExiste) {
        return currentItems.map((item) =>
          item.produto.id === produto.id && item.mercado.id === mercado.id
            ? { ...item, quantidade: item.quantidade + 1 }
            : item,
        )
      }
      return [...currentItems, { produto, preco, mercado, quantidade: 1 }]
    })
  }

  const removeItem = (produtoId: string, mercadoId: string) => {
    if (!podeAlterar()) return
    const itemToRemove = items.find((item) => item.produto.id === produtoId && item.mercado.id === mercadoId)
    if (itemToRemove) {
      toast({
        title: "Produto removido",
        description: `${itemToRemove.produto.produtoname} (${itemToRemove.mercado.nome}) foi removido da sua lista`,
      })
    }
    pendente.current = true
    setItems((currentItems) =>
      currentItems.filter((item) => !(item.produto.id === produtoId && item.mercado.id === mercadoId)),
    )
  }

  const updateQuantity = (produtoId: string, mercadoId: string, quantity: number) => {
    if (quantity <= 0) {
      removeItem(produtoId, mercadoId)
      return
    }
    if (!podeAlterar()) return

    pendente.current = true
    setItems((currentItems) =>
      currentItems.map((item) =>
        item.produto.id === produtoId && item.mercado.id === mercadoId ? { ...item, quantidade: quantity } : item,
      ),
    )
  }

  const clearList = () => {
    if (!podeAlterar()) return
    pendente.current = true
    setItems([])
    toast({
      title: "Lista limpa",
      description: "Todos os itens foram removidos da sua lista",
    })
  }

  // a requisição leva a lista inteira, então o salvamento agendado não é mais necessário;
  // espera os PUTs no ar terminarem para nenhum deles gravar por cima do resultado
  const trocarNoServidor = async (caminho: string, corpo: object | undefined, erroPadrao: string) => {
    const tinhaPendente = timer.current !== null || pendente.current
    cancelarSalvamento()
    try {
      await fila.current
      const response = await apiFetch(caminho, {
        method: "POST",
        body: corpo ? JSON.stringify(corpo) : undefined,
      })
      if (!response.ok) throw new Error(await mensagemDeErro(response, erroPadrao))
      aplicar(await response.json())
    } catch (error) {
      // não deu certo: a alteração que estava esperando ainda precisa ser gravada
      if (tinhaPendente) salvarNoServidor()
      throw error instanceof Error ? error : new Error(erroPadrao)
    }
  }

  const finalizar = async () => {
    if (!podeAlterar()) return
    await trocarNoServidor("/lista/finalizar", { itens: items }, "Não foi possível finalizar a lista")
  }

  const refazerUltima = async () => {
    if (!podeAlterar()) return
    await trocarNoServidor("/lista/refazer", undefined, "Não foi possível refazer a última lista")
  }

  const getTotalByMarket = () => {
    const totals: { [key: string]: { mercado: Mercado; total: number } } = {}

    items.forEach((item) => {
      const marketId = item.mercado.id
      const itemTotal = item.preco.preco * item.quantidade

      if (totals[marketId]) {
        totals[marketId].total += itemTotal
      } else {
        totals[marketId] = {
          mercado: item.mercado,
          total: itemTotal,
        }
      }
    })

    return totals
  }

  // economia = (preço mais caro - preço escolhido) para produtos que aparecem em mais de um mercado
  const getTotalSavings = () => {
    let savings = 0
    const precosPorProduto: { [key: string]: number[] } = {}

    items.forEach((item) => {
      ;(precosPorProduto[item.produto.id] ??= []).push(item.preco.preco)
    })

    Object.values(precosPorProduto).forEach((precos) => {
      if (precos.length > 1) {
        savings += Math.max(...precos) - Math.min(...precos)
      }
    })

    return savings
  }

  const getTotalItems = () => {
    return items.reduce((acc, item) => acc + item.quantidade, 0)
  }

  const getTotalValue = () => {
    return items.reduce((acc, item) => acc + item.preco.preco * item.quantidade, 0)
  }

  return (
    <ShoppingListContext.Provider
      value={{
        items,
        carregado,
        erroCarregar,
        recarregar: () => setTentativa((t) => t + 1),
        salvando,
        salvaEm,
        temUltimaFinalizada,
        addItem,
        removeItem,
        updateQuantity,
        clearList,
        finalizar,
        refazerUltima,
        getTotalByMarket,
        getTotalSavings,
        getTotalItems,
        getTotalValue,
      }}
    >
      {children}
    </ShoppingListContext.Provider>
  )
}

export function useShoppingList() {
  const context = useContext(ShoppingListContext)
  if (context === undefined) {
    throw new Error("useShoppingList deve ser usado dentro de um ShoppingListProvider")
  }
  return context
}
