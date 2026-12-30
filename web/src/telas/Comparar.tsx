import { Fragment, useState } from 'react'
import { ChevronDown, ChevronRight } from 'lucide-react'
import { Bar, BarChart, LabelList, XAxis } from 'recharts'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { ChartContainer, ChartTooltip } from '@/components/ui/chart'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { aVencer, agrupar, mesesProprios, moeda, nomeMes, soma, type Grupo, type Lancamento } from '@/lib/gastos'

const inteiro = (c: number) => Math.round(c / 100).toLocaleString('pt-BR')

/** Lado a lado, com a mesma escala para todos. A cor é da pessoa e não muda com o filtro. */
export function Comparar({ grupos }: { grupos: Grupo[] }) {
  const gente = grupos.filter(g => g.lancs.length)
  const faturas = [...new Set(gente.flatMap(g => g.lancs.map(l => l.fatura)))].sort()
  const comuns = faturas.filter(f => gente.every(g => mesesProprios(g.lancs).includes(f)))
  const anos = [...new Set(faturas.map(f => f.slice(0, 4)))].reverse()
  const opcoes = [
    ...(comuns.length ? [{ value: 'comuns', label: `Só meses em que todos têm fatura (${comuns.length})` }] : []),
    { value: '12', label: 'Últimas 12 faturas' }, ...anos.map(a => ({ value: a, label: a })),
  ]
  const [escolhido, setPeriodo] = useState('')
  const [aberta, setAberta] = useState<string>()
  if (gente.length < 2) return <Card><CardContent className="py-8 text-center text-muted-foreground">{gente.length ? `Só ${gente[0].perfil.nome} tem compras aqui.` : 'Nenhuma compra para comparar.'} Troque o filtro de cartão ou importe a fatura do outro perfil.</CardContent></Card>

  const periodo = opcoes.some(o => o.value === escolhido) ? escolhido : opcoes[0].value
  const meses = periodo === 'comuns' ? comuns : periodo === '12' ? faturas.slice(-12) : faturas.filter(f => f.startsWith(periodo))
  const colunas = gente.map(g => {
    const lancs = g.lancs.filter(l => meses.includes(l.fatura)), total = soma(lancs)
    const proprios = mesesProprios(lancs), n = proprios.length
    const media = n ? soma(lancs.filter(l => proprios.includes(l.fatura))) / n : 0 // sem os meses em que só recebeu de outro perfil
    return { ...g, chave: `p${g.perfil.id}`, lancs, total, n, media, falta: aVencer(g.lancs).reduce((t, p) => t + p.total, 0) }
  })
  const dados = meses.map(m => ({ mes: nomeMes(m).replace('/20', '/'), ...Object.fromEntries(colunas.map(c => [c.chave, soma(c.lancs.filter(l => l.fatura === m))])) }))
  const rotulos = meses.length * colunas.length <= 16

  const linhas = (chave: (l: Lancamento) => string, filtro: (l: Lancamento) => boolean = () => true) => {
    const g = colunas.map(c => agrupar(c.lancs.filter(filtro), chave))
    return [...new Set(g.flatMap(x => [...x.keys()]))].map(nome => ({ nome, v: g.map(x => soma(x.get(nome) ?? [])) }))
      .sort((a, b) => b.v.reduce((s, x) => s + x, 0) - a.v.reduce((s, x) => s + x, 0))
  }
  const cats = linhas(l => l.categoria)
  const topo = Math.max(1, ...cats.flatMap(c => c.v))
  const celulas = (v: number[]) => v.map((x, i) => (
    <TableCell key={colunas[i].chave} className="min-w-44">
      <div className="flex justify-between gap-2 tabular-nums">
        <span>{x ? moeda(x) : <span className="text-muted-foreground">–</span>}</span>
        <span className="text-muted-foreground">{x > 0 && colunas[i].total > 0 ? `${Math.round((x / colunas[i].total) * 100)}%` : ''}</span>
      </div>
      <div className="mt-1 h-1.5 rounded-r" style={{ width: `${Math.max(0, x / topo) * 100}%`, background: colunas[i].cor }} />
    </TableCell>
  ))
  const nome = (c: (typeof colunas)[number]) => <span className="inline-flex items-center gap-2"><span className="size-2.5 rounded-sm" style={{ background: c.cor }} aria-hidden />{c.perfil.nome}</span>

  return (
    <div className="grid gap-4">
      <Select items={opcoes} value={periodo} onValueChange={v => v && setPeriodo(v)}>
        <SelectTrigger aria-label="Período" className="min-w-44 bg-background"><SelectValue /></SelectTrigger>
        <SelectContent>{opcoes.map(o => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}</SelectContent>
      </Select>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {colunas.map(c => (
          <Card key={c.chave}>
            <CardHeader><CardDescription>{nome(c)}</CardDescription><CardTitle className="text-2xl font-semibold">{moeda(c.total)}</CardTitle></CardHeader>
            <CardContent className="text-muted-foreground">
              <div>{c.n} fatura(s){c.n > 0 && `, média de ${moeda(c.media)}`}</div>
              <div>{moeda(c.falta)} em parcelas a vencer</div>
            </CardContent>
          </Card>
        ))}
      </div>

      <Card className="min-w-0">
        <CardHeader>
          <CardTitle>Total por fatura</CardTitle>
          <CardDescription>Em reais. Mês sem barra é mês sem gasto ou sem fatura importada</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="mb-2 flex flex-wrap gap-4 text-muted-foreground">{colunas.map(c => <span key={c.chave}>{nome(c)}</span>)}</div>
          <ChartContainer config={{}} className="aspect-auto h-56" style={{ width: '100%', maxWidth: Math.max(280, meses.length * colunas.length * 70) }}>
            <BarChart data={dados} margin={{ top: 20 }} barGap={2}>
              <XAxis dataKey="mes" tickLine={false} axisLine={{ stroke: 'var(--border)' }} tickMargin={8} />
              <ChartTooltip cursor={{ fill: 'var(--muted)' }} content={({ active, payload }) => active && payload?.[0] ? (
                <div className="grid gap-1 rounded-lg border bg-popover px-3 py-2 shadow-md">
                  <div className="text-muted-foreground">{payload[0].payload.mes}</div>
                  {colunas.map(c => <div key={c.chave} className="flex justify-between gap-4">{nome(c)}<span className="font-medium tabular-nums">{moeda(payload[0].payload[c.chave])}</span></div>)}
                </div>
              ) : null} />
              {colunas.map(c => (
                <Bar key={c.chave} dataKey={c.chave} fill={c.cor} maxBarSize={24} radius={[4, 4, 0, 0]} isAnimationActive={false}>
                  {rotulos && <LabelList dataKey={c.chave} position="top" className="fill-foreground" formatter={v => (Number(v) ? inteiro(Number(v)) : '')} />}
                </Bar>
              ))}
            </BarChart>
          </ChartContainer>
        </CardContent>
      </Card>

      <Card className="min-w-0">
        <CardHeader>
          <CardTitle>Por categoria</CardTitle>
          <CardDescription>A porcentagem é do total de cada pessoa. Clique na categoria para ver os subtipos</CardDescription>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader><TableRow><TableHead>Categoria</TableHead>{colunas.map(c => <TableHead key={c.chave}>{nome(c)}</TableHead>)}</TableRow></TableHeader>
            <TableBody>
              {cats.map(c => (
                <Fragment key={c.nome}>
                  <TableRow className="cursor-pointer" onClick={() => setAberta(aberta === c.nome ? undefined : c.nome)}>
                    <TableCell>
                      <button className="flex items-center gap-1 rounded font-medium outline-offset-2" aria-expanded={aberta === c.nome}>
                        {aberta === c.nome ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}{c.nome}
                      </button>
                    </TableCell>
                    {celulas(c.v)}
                  </TableRow>
                  {aberta === c.nome && linhas(l => l.subtipo, l => l.categoria === c.nome).map(s => (
                    <TableRow key={s.nome} className="bg-muted/30"><TableCell className="pl-9">{s.nome}</TableCell>{celulas(s.v)}</TableRow>
                  ))}
                </Fragment>
              ))}
            </TableBody>
            <TableFooter><TableRow><TableCell>Total</TableCell>{colunas.map(c => <TableCell key={c.chave} className="tabular-nums">{moeda(c.total)}</TableCell>)}</TableRow></TableFooter>
          </Table>
        </CardContent>
      </Card>
    </div>
  )
}
