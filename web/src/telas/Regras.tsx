import { useState, type FormEvent } from 'react'
import { Pencil, Plus, Trash2, X } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { agrupar, moeda, normalizar, regraDe, soma, type Lancamento, type Regra, type Regras } from '@/lib/gastos'
import { RegrasIA } from '@/telas/RegrasIA'

export type Edicao = { original?: string; regra: Regra }
type Salvar = (mudar: (r: Regras) => Pick<Regras, 'ignorar' | 'regras'>) => Promise<boolean>

export function ModalRegra({ edicao, fechar, regras, lancs, salvar }: {
  edicao: Edicao; fechar: () => void; regras: Regras; lancs: Lancamento[]; salvar: Salvar
}) {
  const [r, setR] = useState(edicao.regra)
  const [salvando, setSalvando] = useState(false)
  const casam = normalizar(r.contem) ? [...new Set(lancs.filter(l => normalizar(l.titulo).includes(normalizar(r.contem))).map(l => l.titulo))] : []
  const categorias = [...new Set(regras.regras.map(x => x.categoria))].sort()
  const subtipos = [...new Set(regras.regras.filter(x => normalizar(x.categoria) === normalizar(r.categoria)).map(x => x.subtipo))].sort()
  // reaproveita a grafia que já existe: "alimentacao" vira "Alimentação"
  const grafia = (v: string, lista: string[]) => lista.find(x => normalizar(x) === normalizar(v)) ?? v.trim()

  async function enviar(e: FormEvent) {
    e.preventDefault()
    setSalvando(true)
    const nova = { contem: r.contem.trim(), categoria: grafia(r.categoria, categorias), subtipo: grafia(r.subtipo, subtipos), assinatura: r.assinatura }
    const ok = await salvar(atual => ({
      ignorar: atual.ignorar,
      regras: edicao.original === undefined ? [...atual.regras, nova] : atual.regras.map(x => (x.contem === edicao.original ? nova : x)),
    }))
    setSalvando(false)
    if (ok) fechar()
  }
  const campo = (c: 'contem' | 'categoria' | 'subtipo') => ({ id: c, value: r[c], required: true, autoComplete: 'off', onChange: (e: { target: { value: string } }) => setR({ ...r, [c]: e.target.value }) })

  return (
    <Dialog open onOpenChange={aberto => !aberto && fechar()}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={enviar} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>{edicao.original === undefined ? 'Nova regra' : 'Editar regra'}</DialogTitle>
            <DialogDescription>Todo gasto com esse texto no nome vai para a categoria escolhida.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-2">
            <Label htmlFor="contem">Se o nome contém</Label>
            <Input {...campo('contem')} placeholder="ex.: ifood" autoFocus />
            <p className="text-xs text-muted-foreground">
              {casam.length ? `Encontrado em: ${casam.slice(0, 4).join(', ')}${casam.length > 4 ? ` e mais ${casam.length - 4}` : ''}` : 'Nenhum gasto deste perfil tem esse texto. Acentos e maiúsculas não importam.'}
            </p>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="grid content-start gap-2">
              <Label htmlFor="categoria">Categoria</Label>
              <Input {...campo('categoria')} list="categorias" placeholder="ex.: Alimentação" />
              <datalist id="categorias">{categorias.map(c => <option key={c} value={c} />)}</datalist>
            </div>
            <div className="grid content-start gap-2">
              <Label htmlFor="subtipo">Subtipo</Label>
              <Input {...campo('subtipo')} list="subtipos" placeholder="ex.: iFood" />
              <datalist id="subtipos">{subtipos.map(s => <option key={s} value={s} />)}</datalist>
            </div>
          </div>
          <Label className="flex items-center gap-2 font-normal"><Switch checked={!!r.assinatura} onCheckedChange={v => setR({ ...r, assinatura: v })} /> É uma assinatura</Label>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={fechar}>Cancelar</Button>
            <Button type="submit" disabled={salvando}>Salvar e aplicar</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

export function TelaRegras({ regras, lancs, salvar, editar, confirmar }: {
  regras: Regras; lancs: Lancamento[]; salvar: Salvar; editar: (e: Edicao) => void
  confirmar: (titulo: string, texto: string, acao: () => unknown) => void
}) {
  const [busca, setBusca] = useState('')
  const [ignorar, setIgnorar] = useState('')
  const usos = agrupar(lancs, l => regraDe(l.titulo, regras.regras)?.contem ?? '')
  const visiveis = regras.regras.filter(r => normalizar(`${r.contem} ${r.categoria} ${r.subtipo}`).includes(normalizar(busca)))
  const grupos = [...agrupar(visiveis, r => r.categoria)].sort(([a], [b]) => a.localeCompare(b))

  async function adicionarIgnorado(e: FormEvent) {
    e.preventDefault()
    if (await salvar(a => ({ regras: a.regras, ignorar: [...a.ignorar, ignorar.trim()] }))) setIgnorar('')
  }

  return (
    <div className="grid gap-4">
      <RegrasIA regras={regras} lancs={lancs} salvar={salvar} />
      <Card>
        <CardHeader>
          <CardTitle>Regras <Badge variant="secondary">{regras.regras.length}</Badge></CardTitle>
          <CardDescription>Valem para todos os perfis. Se duas servirem para o mesmo gasto, vence a de texto mais longo.</CardDescription>
          <CardAction><Button onClick={() => editar({ regra: { contem: '', categoria: '', subtipo: '' } })}><Plus /> Nova regra</Button></CardAction>
        </CardHeader>
        <CardContent className="grid gap-4">
          <Input placeholder="Buscar por texto, categoria ou subtipo" aria-label="Buscar regra" value={busca} onChange={e => setBusca(e.target.value)} className="max-w-sm" />
          <Table>
            <TableHeader>
              <TableRow><TableHead>Se o nome contém</TableHead><TableHead>Subtipo</TableHead><TableHead className="text-right">Lançamentos</TableHead><TableHead className="text-right">Total</TableHead><TableHead className="w-20" /></TableRow>
            </TableHeader>
            {grupos.map(([categoria, lista]) => (
              <TableBody key={categoria}>
                <TableRow className="bg-muted/50 hover:bg-muted/50"><TableCell colSpan={5} className="font-medium">{categoria}</TableCell></TableRow>
                {lista.map(r => {
                  const uso = usos.get(r.contem) ?? []
                  return (
                    <TableRow key={r.contem}>
                      <TableCell className="pl-6">{r.contem}</TableCell>
                      <TableCell><Badge variant="secondary">{r.subtipo}</Badge>{r.assinatura && <Badge variant="outline" className="ml-1">assinatura</Badge>}</TableCell>
                      <TableCell className="text-right text-muted-foreground tabular-nums">{uso.length}</TableCell>
                      <TableCell className="text-right tabular-nums">{moeda(soma(uso))}</TableCell>
                      <TableCell className="text-right">
                        <Button variant="ghost" size="icon-sm" aria-label={`Editar ${r.contem}`} onClick={() => editar({ original: r.contem, regra: r })}><Pencil /></Button>
                        <Button variant="ghost" size="icon-sm" aria-label={`Excluir ${r.contem}`} onClick={() => confirmar(
                          `Excluir a regra "${r.contem}"?`, 'Os gastos dela passam para outra regra que sirva ou ficam sem regra.',
                          () => salvar(a => ({ ignorar: a.ignorar, regras: a.regras.filter(x => x.contem !== r.contem) })))}><Trash2 /></Button>
                      </TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
            ))}
          </Table>
          {!visiveis.length && <p className="text-center text-muted-foreground">Nenhuma regra encontrada.</p>}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Não contar como gasto</CardTitle>
          <CardDescription>Linhas da fatura com esses textos ficam fora das contas, como o pagamento da própria fatura.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4">
          <div className="flex flex-wrap gap-2">
            {regras.ignorar.map(t => (
              <Badge key={t} variant="secondary" className="h-7 gap-1 pr-1 text-sm">
                {t}
                <Button variant="ghost" size="icon-xs" aria-label={`Voltar a contar ${t}`} onClick={() => confirmar(
                  `Voltar a contar "${t}"?`, 'Os lançamentos com esse texto passam a entrar nas contas.',
                  () => salvar(a => ({ regras: a.regras, ignorar: a.ignorar.filter(x => x !== t) })))}><X /></Button>
              </Badge>
            ))}
          </div>
          <form onSubmit={adicionarIgnorado} className="flex max-w-sm gap-2">
            <Input value={ignorar} onChange={e => setIgnorar(e.target.value)} required placeholder="ex.: pagamento recebido" aria-label="Texto para não contar" />
            <Button type="submit" variant="outline"><Plus /> Adicionar</Button>
          </form>
        </CardContent>
      </Card>
    </div>
  )
}
