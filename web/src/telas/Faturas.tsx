import { useState, type FormEvent } from 'react'
import { Download, FileText, Trash2, Upload, X } from 'lucide-react'
import { cn } from 'cn'
import { toast } from 'sonner'
import { Button, buttonVariants } from '@/components/ui/button'
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { IconeCartao } from '@/telas/Transferir'
import { lerPdf } from '@/lib/pdf'
import { api, moeda, nomeMes, normalizar, type Arquivo, type Perfil } from '@/lib/gastos'

// O OFX se declara Windows-1252, mas pode vir em UTF-8
async function lerTexto(arquivo: File) {
  const bytes = await arquivo.arrayBuffer()
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes) } catch { return new TextDecoder('windows-1252').decode(bytes) }
}

type Item = { arquivo: File; texto: string; original?: string; fatura: string; cartao: string; erro?: string }

export function ModalImportar({ perfil, arquivos, fechar, pronto }: {
  perfil: Perfil; arquivos: Arquivo[]; fechar: () => void; pronto: (fatura: string) => Promise<void>
}) {
  const [itens, setItens] = useState<Item[]>([])
  const [enviando, setEnviando] = useState(false)
  const chave = (x: { fatura: string; cartao: string }) => `${x.fatura}|${normalizar(x.cartao)}`
  const repetido = (x: Item) => !!x.fatura && itens.filter(y => chave(y) === chave(x)).length > 1
  const existe = (x: Item) => arquivos.some(a => chave(a) === chave(x))
  const substitui = itens.filter(existe).length
  const mudar = (i: number, m: Partial<Item>) => setItens(itens.map((y, k) => (k === i ? { ...y, ...m } : y)))

  async function escolher(lista: FileList | null) {
    const todos = [...(lista ?? [])], aceitos = todos.filter(a => /\.(csv|ofx|pdf)$/i.test(a.name))
    if (aceitos.length < todos.length) toast.warning('Só arquivos .ofx, .csv e .pdf entram na lista')
    // Nubank_2027-01-07.csv -> 2027-01
    const novos = await Promise.all(aceitos.map(async arquivo => {
      const doNome = arquivo.name.match(/(\d{4}-(?:0[1-9]|1[0-2]))-\d{2}/)?.[1] ?? ''
      let texto = '', original: string | undefined
      try {
        if (/\.pdf$/i.test(arquivo.name)) ({ texto, original } = await lerPdf(arquivo))
        else texto = await lerTexto(arquivo)
        const { cartao, fatura } = await api<{ cartao: string; fatura: string }>('identificar', { perfil: perfil.id, conteudo: texto })
        return { arquivo, texto, original, cartao, fatura: fatura || doNome }
      } catch (err) {
        return { arquivo, texto, original, cartao: '', fatura: doNome, erro: (err as Error).message }
      }
    }))
    setItens(antes => [...antes.filter(x => !novos.some(n => n.arquivo.name === x.arquivo.name)), ...novos])
  }
  async function enviar(e: FormEvent) {
    e.preventDefault()
    setEnviando(true)
    const falhas: Item[] = [], feitos: string[] = []
    for (const x of itens) {
      try {
        await api('importar', { perfil: perfil.id, fatura: x.fatura, cartao: x.cartao, nome: x.arquivo.name, conteudo: x.texto, original: x.original, substituir: existe(x) })
        feitos.push(x.fatura)
      } catch (err) {
        falhas.push({ ...x, erro: (err as Error).message })
      }
    }
    if (feitos.length) {
      await pronto(feitos.sort().at(-1)!).catch(err => toast.error((err as Error).message))
      toast.success(feitos.length === 1 ? `Fatura de ${nomeMes(feitos[0])} importada` : `${feitos.length} faturas importadas`)
    }
    if (!falhas.length) return fechar()
    toast.error(`${falhas.length} arquivo(s) não importado(s)`)
    setItens(falhas)
    setEnviando(false)
  }
  return (
    <Dialog open onOpenChange={aberto => !aberto && !enviando && fechar()}>
      <DialogContent className="sm:max-w-lg">
        <form onSubmit={enviar} className="grid min-w-0 gap-4">
          <DialogHeader>
            <DialogTitle>Importar faturas</DialogTitle>
            <DialogDescription>Para o perfil {perfil.nome}. O cartão é identificado pelo arquivo, e você pode trocar o nome. Prefira OFX: no Nubank ele traz também a hora da compra. Em PDF, só a fatura do Mercado Pago.</DialogDescription>
          </DialogHeader>
          <Label htmlFor="arquivos" className="flex cursor-pointer flex-col items-center gap-2 rounded-lg border border-dashed p-6 text-center hover:bg-muted/50 has-focus-visible:ring-3 has-focus-visible:ring-ring/50">
            <Upload className="size-5 text-muted-foreground" />
            {itens.length ? 'Adicionar mais arquivos' : 'Selecionar arquivos OFX, CSV ou PDF'}
            <input id="arquivos" type="file" accept=".ofx,.csv,.pdf" multiple className="sr-only" onChange={e => { escolher(e.target.files); e.target.value = '' }} />
          </Label>
          {itens.length > 0 && (
            <ul className="max-h-80 divide-y overflow-y-auto rounded-lg border">
              {itens.map((x, i) => (
                <li key={x.arquivo.name} className="grid gap-1 p-3">
                  <div className="flex items-center gap-2">
                    <span className="min-w-0 flex-1 truncate" title={x.arquivo.name}>{x.arquivo.name}</span>
                    <Button type="button" variant="ghost" size="icon-sm" aria-label={`Tirar ${x.arquivo.name}`} onClick={() => setItens(itens.filter((_, k) => k !== i))}><X /></Button>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <Input required maxLength={40} list="cartoes" placeholder="Cartão, ex.: Nubank" aria-label={`Cartão de ${x.arquivo.name}`} value={x.cartao} onChange={e => mudar(i, { cartao: e.target.value })} />
                    <Input type="month" required aria-label={`Mês da fatura de ${x.arquivo.name}`} value={x.fatura} onChange={e => mudar(i, { fatura: e.target.value })} />
                  </div>
                  {(x.erro || repetido(x)) && <p className="text-xs text-(--sobe)">{repetido(x) ? 'Há dois arquivos do mesmo cartão e mês. Se tiver OFX e CSV, fique com o OFX' : x.erro}</p>}
                  {existe(x) && <p className="text-xs text-muted-foreground">A fatura {x.cartao} de {nomeMes(x.fatura)} já existe e será substituída</p>}
                </li>
              ))}
              <datalist id="cartoes">{[...new Set(arquivos.map(a => a.cartao))].map(c => <option key={c} value={c} />)}</datalist>
            </ul>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={fechar} disabled={enviando}>Cancelar</Button>
            <Button type="submit" disabled={enviando || !itens.length || itens.some(repetido)}>
              {enviando ? 'Importando…' : `${substitui ? 'Importar e substituir' : 'Importar'}${itens.length > 1 ? ` (${itens.length})` : ''}`}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

export function TelaFaturas({ perfil, arquivos, importar, excluir }: {
  perfil: Perfil; arquivos: Arquivo[]; importar: () => void; excluir: (fatura: string, cartao: string) => void
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Faturas importadas</CardTitle>
        <CardDescription>O arquivo original fica guardado e pode ser baixado. Para ter a hora das compras, importe o mês em OFX.</CardDescription>
        <CardAction><Button onClick={importar}><Upload /> Importar</Button></CardAction>
      </CardHeader>
      <CardContent>
        <Table>
          <TableHeader>
            <TableRow><TableHead>Fatura</TableHead><TableHead>Cartão</TableHead><TableHead>Arquivo</TableHead><TableHead className="text-right">Lançamentos</TableHead><TableHead className="text-right">Total</TableHead><TableHead /></TableRow>
          </TableHeader>
          <TableBody>
            {[...arquivos].sort((a, b) => b.fatura.localeCompare(a.fatura) || a.cartao.localeCompare(b.cartao)).map(arq => {
              const { fatura: f, cartao } = arq
              return (
                <TableRow key={`${f}|${cartao}`}>
                  <TableCell className="font-medium">{nomeMes(f)}</TableCell>
                  <TableCell><span className="inline-flex items-center gap-2"><IconeCartao cartao={cartao} />{cartao}</span></TableCell>
                  <TableCell className="text-muted-foreground"><span className="inline-flex items-center gap-1.5"><FileText className="size-4" />{arq.nome}</span></TableCell>
                  <TableCell className="text-right tabular-nums">{arq.lancamentos}</TableCell>
                  <TableCell className="text-right tabular-nums">{moeda(arq.total)}</TableCell>
                  <TableCell className="text-right">
                    <a className={cn(buttonVariants({ variant: 'outline', size: 'sm' }))} href={`/api/arquivo?perfil=${perfil.id}&fatura=${f}&cartao=${encodeURIComponent(cartao)}`} download={arq.nome}><Download /> Baixar</a>
                    <Button variant="ghost" size="icon-sm" className="ml-1" aria-label={`Excluir fatura ${cartao} de ${nomeMes(f)}`} onClick={() => excluir(f, cartao)}><Trash2 /></Button>
                  </TableCell>
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
        {!arquivos.length && <p className="py-6 text-center text-muted-foreground">Nenhuma fatura neste perfil ainda.</p>}
      </CardContent>
    </Card>
  )
}
