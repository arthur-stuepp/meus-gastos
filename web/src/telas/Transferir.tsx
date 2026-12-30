import { createContext, useContext, useEffect, useState, type FormEvent } from 'react'
import { ArrowRightLeft, CreditCard, MessageSquarePlus, MessageSquareText, Undo2 } from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { api, ehParcela, loja, moeda, nomeMes, normalizar, type Lancamento, type Perfil } from '@/lib/gastos'
import { LOGOS } from '@/lib/logos'

/** Abre o modal que passa uma compra para outro perfil. Fornecido pelo App. */
export const Transferir = createContext<(l: Lancamento) => void>(() => {})

/** Abre o modal da observação. Fornecido pelo App. */
export const Observar = createContext<(l: Lancamento) => void>(() => {})

export function IconeCartao({ cartao }: { cartao: string }) {
  const nome = normalizar(cartao)
  const logo = Object.entries(LOGOS).find(([chave]) => nome.includes(chave))?.[1]
  return (
    <span role="img" aria-label={cartao} title={cartao} style={logo && { background: logo.cor }}
      className={`grid size-5 shrink-0 place-items-center rounded ${logo ? 'text-white' : 'bg-muted text-muted-foreground'}`}>
      {logo ? <svg viewBox="0 0 24 24" className="size-4" fill="currentColor" aria-hidden><path d={logo.d} /></svg> : <CreditCard className="size-3.5" aria-hidden />}
    </span>
  )
}

const BOTAO = 'shrink-0 rounded p-1 text-muted-foreground opacity-60 hover:bg-muted hover:text-foreground hover:opacity-100'

export function TituloCompra({ l, titulo = l.titulo, acoes }: { l: Lancamento; titulo?: string; acoes?: 'todas' | 'obs' }) {
  const abrir = useContext(Transferir), observar = useContext(Observar), t = l.transferencia
  const IconeObs = l.obs ? MessageSquareText : MessageSquarePlus
  return (
    <span className="inline-flex items-center gap-2">
      <IconeCartao cartao={l.cartao} />
      <span className="min-w-28 wrap-anywhere whitespace-normal">{titulo}{l.obs && <span className="block text-xs text-muted-foreground">{l.obs}</span>}</span>
      {t && <Badge variant="outline" title={`Valor cheio: ${moeda(t.cheio)}`}>{t.recebida ? `${t.percentual}% de ${t.de}` : `${t.percentual}% foi para ${t.para}`}</Badge>}
      {acoes && (
        <span className="inline-flex shrink-0">
          <button type="button" aria-label={`Observação de ${titulo}`} title={l.obs ? 'Editar observação' : 'Adicionar observação'} onClick={e => { e.stopPropagation(); observar(l) }} className={BOTAO}><IconeObs className="size-3.5" /></button>
          {acoes === 'todas' && <button type="button" aria-label={`Transferir ${titulo}`} title={t ? 'Ver ou desfazer a transferência' : 'Transferir para outro perfil'} onClick={e => { e.stopPropagation(); abrir(l) }} className={BOTAO}><ArrowRightLeft className="size-3.5" /></button>}
        </span>
      )}
    </span>
  )
}

export function ModalObservacao({ l, fechar, mudou }: { l: Lancamento; fechar: () => void; mudou: () => Promise<unknown> }) {
  const [texto, setTexto] = useState(l.obs ?? '')
  const [salvando, setSalvando] = useState(false)
  const parcelada = ehParcela(l)
  async function salvar(novo: string) {
    setSalvando(true)
    try {
      const { lancamentos } = await api<{ lancamentos: number }>('observacao', { id: l.id, texto: novo })
      await mudou()
      toast.success(!novo ? 'Observação apagada' : parcelada ? `Observação salva em ${lancamentos} parcela(s) já importada(s)` : 'Observação salva')
      fechar()
    } catch (e) {
      toast.error((e as Error).message)
      setSalvando(false)
    }
  }
  return (
    <Dialog open onOpenChange={aberto => !aberto && !salvando && fechar()}>
      <DialogContent>
        <form className="grid min-w-0 gap-4" onSubmit={e => { e.preventDefault(); salvar(texto.trim()) }}>
          <DialogHeader>
            <DialogTitle>Observação</DialogTitle>
            <DialogDescription>
              {parcelada ? `${loja(l.titulo)}. Aparece em todas as parcelas desta compra, inclusive nas próximas faturas que você importar.` : l.titulo}
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-2">
            <Label htmlFor="obs">O que foi</Label>
            <Input id="obs" autoFocus maxLength={200} value={texto} onChange={e => setTexto(e.target.value)} placeholder="Ex.: celular" />
          </div>
          <DialogFooter>
            {l.obs && <Button type="button" variant="ghost" className="sm:mr-auto" disabled={salvando} onClick={() => salvar('')}>Apagar</Button>}
            <Button type="button" variant="outline" disabled={salvando} onClick={fechar}>Cancelar</Button>
            <Button type="submit" disabled={salvando || texto.trim() === (l.obs ?? '')}>Salvar</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

export function ModalTransferir({ perfil, perfis, l, fechar, mudou }: {
  perfil: Perfil; perfis: Perfil[]; l: Lancamento; fechar: () => void; mudou: () => Promise<unknown>
}) {
  const t = l.transferencia, outros = perfis.filter(p => p.id !== perfil.id)
  const [para, setPara] = useState(outros.find(p => p.id === t?.para_id)?.id ?? outros[0]?.id)
  const [dividir, setDividir] = useState(!!t && t.percentual < 100)
  const [texto, setTexto] = useState(String(t && t.percentual < 100 ? t.percentual : 50))
  const [salvando, setSalvando] = useState(false)
  const percentual = dividir ? Number(texto) : 100
  const valido = Number.isInteger(percentual) && percentual >= 1 && percentual <= 100
  const cheio = t?.cheio ?? l.valor, enviado = Math.round((cheio * percentual) / 100)
  const nomePara = outros.find(p => p.id === para)?.nome
  const parcelada = ehParcela(l)

  async function executar(acao: () => Promise<string>) {
    setSalvando(true)
    try {
      const mensagem = await acao()
      await mudou()
      toast.success(mensagem)
      fechar()
    } catch (e) {
      toast.error((e as Error).message)
      setSalvando(false)
    }
  }
  const enviar = (e: FormEvent) => {
    e.preventDefault()
    if (!valido || !para) return
    executar(async () => {
      const { lancamentos } = await api<{ lancamentos: number }>('transferir', { perfil: perfil.id, id: l.id, para, percentual })
      return `${percentual}% passou para ${nomePara}${parcelada ? `, em ${lancamentos} parcela(s) já importada(s)` : ''}. Para desfazer: aba Faturas`
    })
  }
  const desfazer = () => executar(async () => { await api('transferencias/desfazer', { id: t!.id }); return 'Transferência desfeita' })

  return (
    <Dialog open onOpenChange={aberto => !aberto && !salvando && fechar()}>
      <DialogContent>
        <form className="grid min-w-0 gap-4" onSubmit={enviar}>
          <DialogHeader>
            <DialogTitle>{t?.recebida ? 'Compra recebida' : 'Transferir compra'}</DialogTitle>
            <DialogDescription>
              {parcelada ? loja(l.titulo) : l.titulo}, {moeda(cheio)}{parcelada && ' por parcela'}.
              {parcelada && ' Vale para todas as parcelas desta compra, em todas as faturas, inclusive as que ainda vão chegar.'}
            </DialogDescription>
          </DialogHeader>
          {t?.recebida ? <p>{t.percentual}% veio do perfil {t.de}: {moeda(l.valor)}. Desfazer devolve o valor para {t.de}.</p>
            : !outros.length ? <p>Não há outro perfil ativo. Crie um em Perfis.</p> : (
              <>
                <div className="grid gap-2">
                  <Label id="para">Para o perfil</Label>
                  <Select items={outros.map(p => ({ value: p.id, label: p.nome }))} value={para} onValueChange={v => v && setPara(v)}>
                    <SelectTrigger aria-labelledby="para" className="w-full"><SelectValue /></SelectTrigger>
                    <SelectContent>{outros.map(p => <SelectItem key={p.id} value={p.id}>{p.nome}</SelectItem>)}</SelectContent>
                  </Select>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <Button type="button" variant={dividir ? 'outline' : 'default'} aria-pressed={!dividir} onClick={() => setDividir(false)}>Valor inteiro</Button>
                  <Button type="button" variant={dividir ? 'default' : 'outline'} aria-pressed={dividir} onClick={() => setDividir(true)}>Dividir em %</Button>
                </div>
                {dividir && (
                  <div className="grid gap-2">
                    <Label htmlFor="percentual">Quanto vai para {nomePara} (%)</Label>
                    <Input id="percentual" type="number" min={1} max={99} step={1} required value={texto} onChange={e => setTexto(e.target.value)} />
                  </div>
                )}
                {valido && (
                  <p className="rounded-lg bg-muted p-3 tabular-nums">
                    {nomePara}: <b>{moeda(enviado)}</b><br />
                    {percentual === 100 ? `Some do perfil ${perfil.nome}` : <>{perfil.nome}: <b>{moeda(cheio - enviado)}</b></>}
                  </p>
                )}
              </>
            )}
          <DialogFooter>
            {t && <Button type="button" variant="ghost" className="sm:mr-auto" disabled={salvando} onClick={desfazer}><Undo2 /> Desfazer transferência</Button>}
            <Button type="button" variant="outline" disabled={salvando} onClick={fechar}>Cancelar</Button>
            {!t?.recebida && <Button type="submit" disabled={salvando || !valido || !para}>{t ? 'Salvar' : 'Transferir'}</Button>}
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

type Registro = { id: number; titulo: string; cartao: string; parcelas: number | null; percentual: number; fatura: string; de: string; para: string; recebida: boolean; lancamentos: number; total: number }

/** Tudo que saiu ou entrou no perfil. É por aqui que se desfaz uma compra transferida inteira, que some do painel. */
export function TelaTransferencias({ perfil, lancs, mudou }: { perfil: Perfil; lancs: Lancamento[]; mudou: () => Promise<unknown> }) {
  const [lista, setLista] = useState<Registro[]>([])
  useEffect(() => {
    let valendo = true
    api<Registro[]>(`transferencias?perfil=${perfil.id}`).then(r => valendo && setLista(r)).catch(e => toast.error((e as Error).message))
    return () => { valendo = false }
  }, [perfil.id, lancs])

  async function desfazer(id: number) {
    try {
      await api('transferencias/desfazer', { id })
      await mudou()
      toast.success('Transferência desfeita')
    } catch (e) { toast.error((e as Error).message) }
  }
  return (
    <Card>
      <CardHeader>
        <CardTitle>Transferências entre perfis</CardTitle>
        <CardDescription>O que saiu e o que entrou no perfil {perfil.nome}. Para transferir, use as setas ao lado da compra no Painel.</CardDescription>
      </CardHeader>
      {lista.length > 0 && (
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow><TableHead>Compra</TableHead><TableHead>Fatura</TableHead><TableHead>Transferência</TableHead><TableHead className="text-right">Lançamentos</TableHead><TableHead className="text-right">Total</TableHead><TableHead /></TableRow>
            </TableHeader>
            <TableBody>
              {lista.map(t => (
                <TableRow key={t.id}>
                  <TableCell><span className="inline-flex items-center gap-2"><IconeCartao cartao={t.cartao} />{t.titulo}</span></TableCell>
                  <TableCell className="text-muted-foreground">{t.parcelas ? `${t.parcelas}x desde ${nomeMes(t.fatura)}` : nomeMes(t.fatura)}</TableCell>
                  <TableCell>{t.percentual}% {t.recebida ? `veio de ${t.de}` : `foi para ${t.para}`}</TableCell>
                  <TableCell className="text-right tabular-nums">{t.lancamentos}</TableCell>
                  <TableCell className="text-right tabular-nums">{moeda(t.total)}</TableCell>
                  <TableCell className="text-right"><Button variant="outline" size="sm" onClick={() => desfazer(t.id)}><Undo2 /> Desfazer</Button></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      )}
    </Card>
  )
}
