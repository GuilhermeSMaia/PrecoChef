"use client"

import { useState } from "react"
import Link from "next/link"
import { useShoppingList } from "@/context/shopping-list-context"
import { useAuth } from "@/context/auth-context"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { Separator } from "@/components/ui/separator"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Trash2, RotateCcw, ShoppingCart, Plus, Minus, Loader2, LogIn, CheckCircle2, AlertCircle } from "lucide-react"
import { useToast } from "@/components/ui/use-toast"
import { exportarListaPdf } from "@/lib/exportar-lista-pdf"

const formatarDataHora = (iso: string) =>
  new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })

export function ShoppingList() {
  const {
    items,
    carregado,
    erroCarregar,
    recarregar,
    salvando,
    salvaEm,
    temUltimaFinalizada,
    removeItem,
    updateQuantity,
    clearList,
    finalizar,
    refazerUltima,
    getTotalByMarket,
    getTotalSavings,
    getTotalItems,
    getTotalValue,
  } = useShoppingList()
  const { usuario, carregando: carregandoAuth } = useAuth()
  const { toast } = useToast()
  const [finalizando, setFinalizando] = useState(false)
  const [refazendo, setRefazendo] = useState(false)
  const [confirmarRefazer, setConfirmarRefazer] = useState(false)

  // gera o PDF e só então guarda a lista como "última finalizada" (e a esvazia).
  // exportarListaPdf abre a aba antes do primeiro await, por isso é chamada logo no clique
  const handleFinalizar = async () => {
    const pdf = exportarListaPdf("Lista de Compras", items)
    setFinalizando(true)
    try {
      try {
        await pdf
      } catch (error) {
        console.error("Erro ao gerar PDF:", error)
        toast({ title: "Erro ao gerar PDF", description: "Tente novamente.", variant: "destructive" })
        return
      }

      await finalizar()
      toast({
        title: "Compra finalizada",
        description: "Sua lista foi guardada. Use \"Refazer última lista\" para montá-la de novo.",
      })
    } catch (error) {
      toast({
        title: "Erro ao finalizar",
        description: error instanceof Error ? error.message : "Tente novamente.",
        variant: "destructive",
      })
    } finally {
      setFinalizando(false)
    }
  }

  const handleRefazer = async () => {
    setConfirmarRefazer(false)
    setRefazendo(true)
    try {
      await refazerUltima()
      toast({ title: "Lista refeita", description: "Os itens da última lista finalizada estão de volta." })
    } catch (error) {
      toast({
        title: "Erro ao refazer a lista",
        description: error instanceof Error ? error.message : "Tente novamente.",
        variant: "destructive",
      })
    } finally {
      setRefazendo(false)
    }
  }

  // com a lista atual vazia não há o que perder; com itens, pede confirmação antes de trocar
  const pedirRefazer = () => {
    if (items.length === 0) handleRefazer()
    else setConfirmarRefazer(true)
  }

  const botaoRefazer = (
    <Button
      variant="outline"
      size="sm"
      onClick={pedirRefazer}
      disabled={refazendo || finalizando}
      className="gap-1 theme-transition"
    >
      {refazendo ? <Loader2 className="h-4 w-4 animate-spin" /> : <RotateCcw className="h-4 w-4" />}
      Refazer última lista
    </Button>
  )

  const dialogoRefazer = (
    <AlertDialog open={confirmarRefazer} onOpenChange={setConfirmarRefazer}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Refazer a última lista?</AlertDialogTitle>
          <AlertDialogDescription>
            Os itens da sua lista atual serão substituídos pelos da última lista que você finalizou.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancelar</AlertDialogCancel>
          <AlertDialogAction onClick={handleRefazer}>Substituir</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )

  if (carregandoAuth || (usuario && !carregado && !erroCarregar)) {
    return (
      <div className="flex justify-center py-12">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    )
  }

  if (!usuario) {
    return (
      <div className="text-center py-12 bg-muted/30 rounded-lg theme-transition">
        <ShoppingCart className="mx-auto h-12 w-12 text-muted-foreground mb-4" />
        <h3 className="text-xl font-medium mb-2">Entre para montar sua lista</h3>
        <p className="text-muted-foreground mb-6">
          Sua lista de compras fica salva na sua conta, e você a encontra em qualquer dispositivo.
        </p>
        <div className="flex flex-col sm:flex-row gap-2 justify-center">
          <Button asChild className="gap-2 theme-transition">
            <Link href="/login?redirect=/lista&motivo=lista">
              <LogIn className="h-4 w-4" />
              Entrar
            </Link>
          </Button>
          <Button asChild variant="outline" className="theme-transition">
            <Link href="/cadastro?redirect=/lista&motivo=lista">Criar conta</Link>
          </Button>
        </div>
      </div>
    )
  }

  if (erroCarregar) {
    return (
      <div className="text-center py-12 bg-muted/30 rounded-lg theme-transition">
        <AlertCircle className="mx-auto h-12 w-12 text-destructive mb-4" />
        <h3 className="text-xl font-medium mb-2">Não foi possível carregar sua lista</h3>
        <p className="text-muted-foreground mb-6">{erroCarregar}</p>
        <Button onClick={recarregar} className="theme-transition">
          Tentar novamente
        </Button>
      </div>
    )
  }

  const totalByMarket = getTotalByMarket()
  const totalSavings = getTotalSavings()
  const totalItems = getTotalItems()
  const totalValue = getTotalValue()

  const itemsByMarket: Record<string, typeof items> = {}
  items.forEach((item) => {
    const marketId = item.mercado.id
    if (!itemsByMarket[marketId]) {
      itemsByMarket[marketId] = []
    }
    itemsByMarket[marketId].push(item)
  })

  if (items.length === 0) {
    return (
      <div className="text-center py-12 bg-muted/30 rounded-lg theme-transition">
        <ShoppingCart className="mx-auto h-12 w-12 text-muted-foreground mb-4" />
        <h3 className="text-xl font-medium mb-2">Sua lista está vazia</h3>
        <p className="text-muted-foreground mb-6">Adicione produtos à sua lista para começar a economizar.</p>
        <div className="flex flex-col sm:flex-row gap-2 justify-center">
          <Button asChild className="theme-transition">
            <Link href="/produtos">Ver produtos</Link>
          </Button>
          {temUltimaFinalizada && botaoRefazer}
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col-reverse sm:flex-row gap-4 items-start sm:items-center justify-between">
        <p className="flex items-center gap-1 text-xs text-muted-foreground" aria-live="polite">
          {salvando ? (
            <>
              <Loader2 className="h-3 w-3 animate-spin" />
              Salvando…
            </>
          ) : salvaEm ? (
            <>
              <CheckCircle2 className="h-3 w-3" />
              Salva na sua conta em {formatarDataHora(salvaEm)}
            </>
          ) : null}
        </p>

        <div className="flex flex-wrap gap-2">
          {temUltimaFinalizada && botaoRefazer}
          <Button variant="outline" size="sm" onClick={clearList} className="gap-1 theme-transition">
            <Trash2 className="h-4 w-4" />
            Limpar
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 space-y-6">
          {Object.entries(itemsByMarket).map(([marketId, marketItems]) => {
            const marketData = totalByMarket[marketId]
            if (!marketData) return null

            return (
              <Card key={marketId} className="theme-transition hover-lift">
                <CardHeader className="pb-2">
                  <CardTitle className="flex justify-between items-center">
                    <div>
                      <span>{marketData.mercado.nome}</span>
                    </div>
                    <span>R$ {marketData.total.toFixed(2).replace(".", ",")}</span>
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <ul className="space-y-2">
                    {marketItems.map((item) => (
                      <li
                        key={`${item.produto.id}-${item.mercado.id}`}
                        className="flex items-center justify-between py-2 border-b last:border-0 theme-transition"
                      >
                        <div className="flex-1">
                          <p className="font-medium">{item.produto.produtoname}</p>
                          <p className="text-sm text-muted-foreground">
                            {item.produto.medida} - R$ {item.preco.preco.toFixed(2).replace(".", ",")}
                          </p>
                        </div>

                        <div className="flex items-center gap-2">
                          <Button
                            variant="outline"
                            size="icon"
                            className="h-8 w-8 theme-transition"
                            onClick={() => updateQuantity(item.produto.id, item.mercado.id, item.quantidade - 1)}
                          >
                            <Minus className="h-3 w-3" />
                          </Button>

                          <span className="w-8 text-center">{item.quantidade}</span>

                          <Button
                            variant="outline"
                            size="icon"
                            className="h-8 w-8 theme-transition"
                            onClick={() => updateQuantity(item.produto.id, item.mercado.id, item.quantidade + 1)}
                          >
                            <Plus className="h-3 w-3" />
                          </Button>

                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8 text-destructive theme-transition"
                            onClick={() => removeItem(item.produto.id, item.mercado.id)}
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </div>
                      </li>
                    ))}
                  </ul>
                </CardContent>
              </Card>
            )
          })}
        </div>

        <div>
          <Card className="theme-transition hover-lift">
            <CardHeader>
              <CardTitle>Resumo</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex justify-between">
                <span>Total de itens:</span>
                <span>{totalItems}</span>
              </div>

              <Separator className="theme-transition" />

              <div className="space-y-2">
                <p className="font-medium">Total por mercado:</p>
                {Object.entries(totalByMarket).map(([marketId, marketData]) => (
                  <div key={marketId} className="flex justify-between text-sm">
                    <span>{marketData.mercado.nome}:</span>
                    <span>R$ {marketData.total.toFixed(2).replace(".", ",")}</span>
                  </div>
                ))}
              </div>

              <Separator className="theme-transition" />

              <div className="flex justify-between font-bold">
                <span>Valor total:</span>
                <span>R$ {totalValue.toFixed(2).replace(".", ",")}</span>
              </div>

              {totalSavings > 0 && (
                <div className="savings-card p-3 rounded-md">
                  <p className="font-medium">Economia estimada: R$ {totalSavings.toFixed(2).replace(".", ",")}</p>
                </div>
              )}
            </CardContent>
            <CardFooter className="flex-col gap-2">
              <Button
                className="w-full gap-2 theme-transition"
                onClick={handleFinalizar}
                disabled={finalizando || refazendo}
              >
                {finalizando && <Loader2 className="h-4 w-4 animate-spin" />}
                Finalizar compra
              </Button>
              <p className="text-xs text-muted-foreground text-center">
                Gera o PDF da lista e a guarda como sua última lista.
              </p>
            </CardFooter>
          </Card>
        </div>
      </div>

      {dialogoRefazer}
    </div>
  )
}
