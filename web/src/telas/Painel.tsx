import { Fragment, useState } from 'react'
import { ChevronDown, ChevronRight, Copy, Plus, TrendingDown, TrendingUp, X } from 'lucide-react'
import { Bar, BarChart, Cell, LabelList, XAxis } from 'recharts'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { ChartContainer, ChartTooltip } from '@/components/ui/chart'
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { agrupar, assinaturas, dataBr, loja, moeda, nomeMes, semRegra, soma, somarMes, type Lancamento, type Regra } from '@/lib/gastos'
import { NoMapa, Quando } from '@/telas/Compra'
import { IconeCartao, TituloCompra } from '@/telas/Transferir'

function Variacao({ atual, antes, tem }: { atual: number; antes: number; tem: boolean }) {
  if (!tem) return <span className="text-muted-foreground">–</span>
  const d = atual - antes
  if (!d) return <span className="text-muted-foreground">igual</span>
  const Icone = d > 0 ? TrendingUp : TrendingDown
  const sinal = d > 0 ? '+' : '−'
  return (
    <span className={`inline-flex items-center gap-1 ${d > 0 ? 'text-(--sobe)' : 'text-(--desce)'}`}>
      <Icone className="size-4" aria-hidden />
      {sinal}{moeda(Math.abs(d))} {antes > 0 ? `(${sinal}${Math.abs((d / antes) * 100).toFixed(0)}%)` : '(novo)'}
    </span>
  )
}

function comparar(chave: (l: Lancamento) => string, atual: Lancamento[], antes: Lancamento[]) {
  const a = agrupar(atual, chave), b = agrupar(antes, chave)
  return [...new Set([...a.keys(), ...b.keys()])]
    .map(nome => ({ nome, atual: a.get(nome) ?? [], antes: b.get(nome) ?? [] }))
    .map(x => ({ ...x, va: soma(x.atual), vb: soma(x.antes) }))
    .sort((x, y) => y.va - x.va || y.vb - x.vb)
}

/** Quanto da fatura veio de cada cartão. */
function PorCartao({ lancs }: { lancs: Lancamento[] }) {
  return (
    <ul className="mt-2 grid gap-1 text-foreground">
      {[...agrupar(lancs, l => l.cartao)].map(([cartao, l]) => ({ cartao, valor: soma(l) })).sort((a, b) => b.valor - a.valor).map(c => (
        <li key={c.cartao} className="flex items-center justify-between gap-4">
          <span className="inline-flex items-center gap-2"><IconeCartao cartao={c.cartao} />{c.cartao}</span>
          <span className="tabular-nums">{moeda(c.valor)}</span>
        </li>
      ))}
    </ul>
  )
}

type Props = {
  regras: Regra[]
  lancs: Lancamento[]
  faturas: string[]
  fatura: string
  setFatura: (f: string) => void
  criarRegra: (titulo: string) => void
}

export function Painel({ regras, lancs, faturas, fatura, setFatura, criarRegra }: Props) {
  const [filtro, setFiltro] = useState<{ cat?: string; sub?: string }>({})
  const anterior = faturas[faturas.indexOf(fatura) - 1]
  const doMes = lancs.filter(l => l.fatura === fatura)
  const doAntes = lancs.filter(l => l.fatura === anterior)
  const variosCartoes = new Set(lancs.map(l => l.cartao)).size > 1
  const total = soma(doMes), antes = soma(doAntes)
  const passa = (l: Lancamento) => (!filtro.cat || l.categoria === filtro.cat) && (!filtro.sub || l.subtipo === filtro.sub)
  const nomeFiltro = [filtro.cat, filtro.sub].filter(Boolean).join(' › ') || 'Total'
  const cats = comparar(l => l.categoria, doMes, doAntes)
  const maior = Math.max(1, ...cats.map(c => c.va))
  const serie = faturas.slice(-12).map(f => ({ f, mes: nomeMes(f), valor: soma(lancs.filter(l => l.fatura === f && passa(l))) / 100 }))
  const lista = doMes.filter(passa)
  const outros = semRegra(lancs)
  const parcelas = doMes.flatMap(l => {
    const m = l.titulo.match(/parcela (\d+)\/(\d+)/i)
    if (!m) return []
    const faltam = Number(m[2]) - Number(m[1])
    return [{ l, numero: `${m[1]} de ${m[2]}`, faltam, resta: faltam * l.valor, fim: somarMes(fatura, faltam) }]
  }).sort((a, b) => b.l.valor - a.l.valor)
  // as que não vieram neste mês continuam na lista por 6 faturas, para dar para notar
  const contas = assinaturas(lancs, regras).flatMap(a => {
    const ate = a.lancs.filter(l => l.fatura <= fatura)
    const ultima = ate.map(l => l.fatura).sort().at(-1)
    if (!ultima || ultima < somarMes(fatura, -6)) return []
    const cobradas = ate.filter(l => l.fatura === ultima)
    return [{ ...a, ultima, veio: ultima === fatura, valor: soma(cobradas), dia: cobradas.map(l => l.data).sort().at(-1)!, vezes: new Set(ate.map(l => l.fatura)).size, cat: cobradas[0] }]
  }).sort((a, b) => Number(b.veio) - Number(a.veio) || b.valor - a.valor)
  const contasDoMes = contas.filter(c => c.veio)
  const totalContas = contasDoMes.reduce((t, c) => t + c.valor, 0)
  const totalParcelas = soma(parcelas.map(p => p.l))

  const limpar = filtro.cat && (
    <CardAction>
      <Button variant="outline" size="sm" onClick={() => setFiltro({})}><X /> Limpar filtro</Button>
    </CardAction>
  )

  async function copiar() {
    try {
      await navigator.clipboard.writeText('Crie regras no regras.json para estes gastos sem regra:\n' +
        outros.map(o => `- ${o.titulo} | ${o.vezes}x | ${moeda(o.total)} | ${o.compras.map(c => c.quando).join(', ')}${o.obs.length ? ` | obs: ${o.obs.join('; ')}` : ''}`).join('\n'))
      toast.success('Copiado. Cole no chat do Claude Code')
    } catch {
      toast.error('O navegador não deixou copiar')
    }
  }

  function linha(x: (typeof cats)[number], cat: string, sub?: string) {
    const aberta = filtro.cat === cat
    const marcada = aberta && filtro.sub === sub
    const clicar = () => setFiltro(marcada ? (sub ? { cat } : {}) : { cat, sub })
    return (
      <TableRow className="cursor-pointer" data-state={marcada ? 'selected' : undefined} onClick={clicar}>
        <TableCell>
          <button className={`flex items-center gap-1 rounded outline-offset-2 ${sub ? 'pl-6' : 'font-medium'}`} aria-expanded={sub ? marcada : aberta}>
            {((sub ? marcada : aberta) ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />)}
            {x.nome}
          </button>
        </TableCell>
        <TableCell className="w-1/4 min-w-24">
          <div className="h-3 rounded-r bg-(--serie)" style={{ width: `${Math.max(0, (x.va / maior) * 100)}%` }} />
        </TableCell>
        <TableCell className="text-right tabular-nums">{moeda(x.va)}</TableCell>
        <TableCell className="text-right text-muted-foreground tabular-nums">{total > 0 ? `${((x.va / total) * 100).toFixed(0)}%` : '–'}</TableCell>
        <TableCell className="text-right text-muted-foreground tabular-nums">{anterior ? moeda(x.vb) : '–'}</TableCell>
        <TableCell className="text-right tabular-nums"><Variacao atual={x.va} antes={x.vb} tem={!!anterior} /></TableCell>
      </TableRow>
    )
  }

  const compra = (l: Lancamento, i: number) => (
    <TableRow key={i} className="bg-muted/30">
      <TableCell colSpan={2} className="pl-14">
        <div className="flex gap-4"><span className="w-48 shrink-0 text-muted-foreground tabular-nums"><Quando l={l} /></span><TituloCompra l={l} acoes="todas" /></div>
      </TableCell>
      <TableCell className="text-right tabular-nums">{moeda(l.valor)}</TableCell>
      <TableCell colSpan={3} className="pl-6"><NoMapa local={l.local} /></TableCell>
    </TableRow>
  )

  return (
    <div className="grid gap-4">
      <div className="grid gap-4 sm:grid-cols-3">
        <Card>
          <CardHeader>
            <CardDescription>Fatura de {nomeMes(fatura)}</CardDescription>
            <CardTitle className="text-3xl font-semibold">{moeda(total)}</CardTitle>
          </CardHeader>
          <CardContent className="text-muted-foreground">{doMes.length} lançamentos{variosCartoes && <PorCartao lancs={doMes} />}</CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardDescription>Fatura anterior</CardDescription>
            <CardTitle className="text-3xl font-semibold">{anterior ? moeda(antes) : '–'}</CardTitle>
          </CardHeader>
          <CardContent className="text-muted-foreground">{anterior ? nomeMes(anterior) : 'Importe outro mês para comparar'}{variosCartoes && <PorCartao lancs={doAntes} />}</CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardDescription>Variação</CardDescription>
            <CardTitle className="text-xl leading-9 font-semibold"><Variacao atual={total} antes={antes} tem={!!anterior} /></CardTitle>
          </CardHeader>
          <CardContent className="text-muted-foreground">de uma fatura para a outra</CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Por categoria</CardTitle>
          <CardDescription>Clique na categoria para ver os subtipos e no subtipo para ver as compras</CardDescription>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Categoria</TableHead><TableHead />
                <TableHead className="text-right">{nomeMes(fatura)}</TableHead>
                <TableHead className="text-right">% do total</TableHead>
                <TableHead className="text-right">{anterior ? nomeMes(anterior) : 'Anterior'}</TableHead>
                <TableHead className="text-right">Variação</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {cats.map(c => (
                <Fragment key={c.nome}>
                  {linha(c, c.nome)}
                  {filtro.cat === c.nome && comparar(l => l.subtipo, c.atual, c.antes).map(s => (
                    <Fragment key={s.nome}>
                      {linha(s, c.nome, s.nome)}
                      {filtro.sub === s.nome && s.atual.map(compra)}
                    </Fragment>
                  ))}
                </Fragment>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      {outros.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Sem regra <Badge variant="secondary">{outros.length}</Badge></CardTitle>
            <CardDescription>Ainda falta dizer o que são. Crie a regra aqui ou copie e cole no Claude Code.</CardDescription>
            <CardAction><Button size="sm" onClick={copiar}><Copy /> Copiar para o chat</Button></CardAction>
          </CardHeader>
          <CardContent>
            <Table>
              <TableBody>
                {outros.map(o => (
                  <TableRow key={o.titulo}>
                    <TableCell className="text-muted-foreground tabular-nums">
                      {o.compras.slice(0, 4).map((c, i) => <div key={i} className="flex gap-4">{c.quando}<NoMapa local={c.local} /></div>)}
                      {o.compras.length > 4 && <div>e mais {o.compras.length - 4}</div>}
                    </TableCell>
                    <TableCell><span className="inline-flex items-center gap-2">{o.cartoes.map(c => <IconeCartao key={c} cartao={c} />)}{o.titulo}</span>{o.obs.map(x => <div key={x} className="pl-7 text-xs whitespace-normal text-muted-foreground">{x}</div>)}</TableCell>
                    <TableCell className="text-right text-muted-foreground">{o.vezes}x</TableCell>
                    <TableCell className="text-right tabular-nums">{moeda(o.total)}</TableCell>
                    <TableCell className="text-right"><Button variant="outline" size="sm" onClick={() => criarRegra(o.titulo)}><Plus /> Criar regra</Button></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Parcelamentos <Badge variant="secondary">{parcelas.length}</Badge></CardTitle>
          <CardDescription>
            {parcelas.length ? `${moeda(totalParcelas)} em parcelas na fatura de ${nomeMes(fatura)}${total > 0 ? `, ${((totalParcelas / total) * 100).toFixed(0)}% do total` : ''}` : `Nenhuma parcela na fatura de ${nomeMes(fatura)}`}
          </CardDescription>
        </CardHeader>
        {parcelas.length > 0 && (
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Compra</TableHead><TableHead>Categoria</TableHead><TableHead>Parcela</TableHead>
                  <TableHead className="text-right">No mês</TableHead><TableHead className="text-right">Ainda falta</TableHead><TableHead className="text-right">Termina em</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {parcelas.map((p, i) => (
                  <TableRow key={i}>
                    <TableCell><TituloCompra l={p.l} titulo={loja(p.l.titulo)} acoes="todas" />{p.l.momento && <div className="text-xs text-muted-foreground">comprado em {dataBr(p.l.momento.slice(0, 10))}</div>}</TableCell>
                    <TableCell className="text-muted-foreground">{p.l.categoria} › {p.l.subtipo}</TableCell>
                    <TableCell className="tabular-nums">{p.numero}</TableCell>
                    <TableCell className="text-right tabular-nums">{moeda(p.l.valor)}</TableCell>
                    <TableCell className="text-right tabular-nums">{p.faltam ? moeda(p.resta) : <span className="text-muted-foreground">última</span>}</TableCell>
                    <TableCell className="text-right">{nomeMes(p.fim)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
              <TableFooter>
                <TableRow>
                  <TableCell colSpan={3}>Total no mês</TableCell>
                  <TableCell className="text-right tabular-nums">{moeda(totalParcelas)}</TableCell>
                  <TableCell className="text-right tabular-nums">{moeda(parcelas.reduce((t, p) => t + p.resta, 0))}</TableCell>
                  <TableCell />
                </TableRow>
              </TableFooter>
            </Table>
          </CardContent>
        )}
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Assinaturas <Badge variant="secondary">{contasDoMes.length}</Badge></CardTitle>
          <CardDescription>
            {moeda(totalContas)} na fatura de {nomeMes(fatura)}{total > 0 && `, ${((totalContas / total) * 100).toFixed(0)}% do total`}. Inclui contas que se repetem com o mesmo valor, uma vez por mês, em 3 ou mais faturas.
          </CardDescription>
        </CardHeader>
        {contas.length > 0 && (
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Assinatura</TableHead><TableHead>Categoria</TableHead><TableHead>Identificada por</TableHead>
                  <TableHead className="text-right">Já veio em</TableHead><TableHead className="text-right">Última cobrança</TableHead><TableHead className="text-right">No mês</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {contas.map(c => (
                  <TableRow key={`${c.nome}|${c.lancs[0].valor}|${c.marcada}`} className={c.veio ? '' : 'text-muted-foreground'}>
                    <TableCell><span className="inline-flex items-center gap-2"><IconeCartao cartao={c.cat.cartao} />{c.nome}</span></TableCell>
                    <TableCell className="text-muted-foreground">{c.cat.categoria} › {c.cat.subtipo}</TableCell>
                    <TableCell><Badge variant={c.marcada ? 'secondary' : 'outline'}>{c.marcada ? 'regra' : 'repetição'}</Badge></TableCell>
                    <TableCell className="text-right tabular-nums">{c.vezes} {c.vezes === 1 ? 'fatura' : 'faturas'}</TableCell>
                    <TableCell className="text-right tabular-nums">{dataBr(c.dia)}</TableCell>
                    <TableCell className="text-right tabular-nums">{c.veio ? moeda(c.valor) : `não veio (era ${moeda(c.valor)})`}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
              <TableFooter>
                <TableRow><TableCell colSpan={5}>Total no mês</TableCell><TableCell className="text-right tabular-nums">{moeda(totalContas)}</TableCell></TableRow>
              </TableFooter>
            </Table>
          </CardContent>
        )}
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Evolução: {nomeFiltro}</CardTitle>
          <CardDescription>Últimas 12 faturas. Clique numa barra para abrir o mês</CardDescription>
          {limpar}
        </CardHeader>
        <CardContent>
          <ChartContainer config={{ valor: { label: nomeFiltro } }} className="aspect-auto h-56" style={{ width: '100%', maxWidth: Math.max(240, serie.length * 110) }}>
            <BarChart data={serie} margin={{ top: 24 }}>
              <XAxis dataKey="mes" tickLine={false} axisLine={{ stroke: 'var(--border)' }} tickMargin={8} />
              <ChartTooltip cursor={{ fill: 'var(--muted)' }} content={({ active, payload }) => active && payload?.[0] ? (
                <div className="rounded-lg border bg-popover px-3 py-2 shadow-md">
                  <div className="text-muted-foreground">{payload[0].payload.mes}</div>
                  <div className="font-medium">{moeda(payload[0].payload.valor * 100)}</div>
                </div>
              ) : null} />
              <Bar dataKey="valor" barSize={24} radius={[4, 4, 0, 0]} isAnimationActive={false} className="cursor-pointer"
                onClick={(_, i) => setFatura(serie[i].f)}>
                {serie.map(s => <Cell key={s.f} fill={s.f === fatura ? 'var(--serie)' : 'var(--serie-apagada)'} />)}
                <LabelList dataKey="valor" position="top" className="fill-foreground" formatter={v => Math.round(Number(v)).toLocaleString('pt-BR')} />
              </Bar>
            </BarChart>
          </ChartContainer>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Lançamentos: {nomeFiltro}</CardTitle>
          <CardDescription>{nomeMes(fatura)}, {lista.length} lançamentos, {moeda(soma(lista))}</CardDescription>
          {limpar}
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow><TableHead>Data</TableHead><TableHead>Lançamento</TableHead><TableHead>Onde você estava</TableHead><TableHead>Categoria</TableHead><TableHead className="text-right">Valor</TableHead></TableRow>
            </TableHeader>
            <TableBody>
              {lista.map((l, i) => (
                <TableRow key={i}>
                  <TableCell className="tabular-nums"><Quando l={l} /></TableCell>
                  <TableCell><TituloCompra l={l} acoes="todas" /></TableCell>
                  <TableCell><NoMapa local={l.local} /></TableCell>
                  <TableCell><Badge variant="secondary">{l.categoria} › {l.subtipo}</Badge></TableCell>
                  <TableCell className="text-right tabular-nums">{moeda(l.valor)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  )
}
