import { Fragment, useState, type ReactNode } from 'react'
import { ChevronDown, ChevronRight, TrendingDown, TrendingUp } from 'lucide-react'
import { Bar, BarChart, CartesianGrid, LabelList, Line, LineChart, XAxis, YAxis } from 'recharts'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { ChartContainer, ChartTooltip } from '@/components/ui/chart'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { aVencer, agrupar, ehParcela, loja, moeda, nomeMes, soma, type Lancamento } from '@/lib/gastos'
import { NoMapa, Quando } from '@/telas/Compra'
import { IconeCartao, TituloCompra } from '@/telas/Transferir'

const inteiro = (c: number) => Math.round(c / 100).toLocaleString('pt-BR')
const diasEntre = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5)
const calor = (v: number, topo: number) => (v > 0 ? { background: `color-mix(in srgb, var(--serie) ${Math.round(6 + (v / topo) * 44)}%, transparent)` } : undefined)

function Quadro({ titulo, texto, children }: { titulo: string; texto: string; children: ReactNode }) {
  return (
    <Card className="min-w-0">
      <CardHeader><CardTitle>{titulo}</CardTitle><CardDescription>{texto}</CardDescription></CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  )
}
const Vazio = ({ children }: { children: ReactNode }) => <p className="py-4 text-muted-foreground">{children}</p>

function Dica({ titulo, linhas }: { titulo: string; linhas: { nome: string; valor: number; cor?: string }[] }) {
  return (
    <div className="grid gap-1 rounded-lg border bg-popover px-3 py-2 shadow-md">
      <div className="text-muted-foreground">{titulo}</div>
      {linhas.map(l => (
        <div key={l.nome} className="flex items-center gap-2">
          {l.cor && <span className="h-0.5 w-3" style={{ background: l.cor }} />}
          <span className="font-medium">{moeda(l.valor)}</span><span className="text-muted-foreground">{l.nome}</span>
        </div>
      ))}
    </div>
  )
}

/** Categoria x mês, com subtipos ao abrir. */
function Matriz({ lancs, meses, comFatura, juntos }: { juntos: boolean; lancs: Lancamento[]; meses: string[]; comFatura: string[] }) {
  const [aberta, setAberta] = useState<string>()
  const [subAberto, setSubAberto] = useState<string>()
  const grupos = (l: Lancamento[], chave: (x: Lancamento) => string) =>
    [...agrupar(l, chave)].map(([nome, itens]) => ({ nome, itens, total: soma(itens) })).sort((a, b) => b.total - a.total)
  const cats = grupos(lancs, l => l.categoria)
  const porMes = (l: Lancamento[]) => meses.map(m => soma(l.filter(x => x.fatura === m)))
  const topo = Math.max(1, ...cats.flatMap(c => porMes(c.itens)))
  const celulas = (l: Lancamento[], total: number, pinta = true) => (
    <>
      {porMes(l).map((v, i) => (
        <TableCell key={meses[i]} className="text-right tabular-nums" style={pinta ? calor(v, topo) : undefined}>
          {v ? inteiro(v) : <span className="text-muted-foreground">{comFatura.includes(meses[i]) ? '–' : ''}</span>}
        </TableCell>
      ))}
      <TableCell className="text-right font-medium tabular-nums">{inteiro(total)}</TableCell>
      <TableCell className="text-right text-muted-foreground tabular-nums">{inteiro(total / comFatura.length)}</TableCell>
    </>
  )
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Categoria (R$)</TableHead>
          {meses.map(m => <TableHead key={m} className="text-right">{nomeMes(m).replace('/20', '/')}</TableHead>)}
          <TableHead className="text-right">Total</TableHead><TableHead className="text-right">Média</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {cats.map(c => (
          <Fragment key={c.nome}>
            <TableRow className="cursor-pointer" onClick={() => { setAberta(aberta === c.nome ? undefined : c.nome); setSubAberto(undefined) }}>
              <TableCell>
                <button className="flex items-center gap-1 font-medium" aria-expanded={aberta === c.nome}>
                  {aberta === c.nome ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}{c.nome}
                </button>
              </TableCell>
              {celulas(c.itens, c.total)}
            </TableRow>
            {aberta === c.nome && grupos(c.itens, l => l.subtipo).map(s => (
              <Fragment key={s.nome}>
                <TableRow className="cursor-pointer" onClick={() => setSubAberto(subAberto === s.nome ? undefined : s.nome)}>
                  <TableCell>
                    <button className="flex items-center gap-1 pl-6" aria-expanded={subAberto === s.nome}>
                      {subAberto === s.nome ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}{s.nome}
                    </button>
                  </TableCell>
                  {celulas(s.itens, s.total)}
                </TableRow>
                {subAberto === s.nome && s.itens.map((l, i) => (
                  <TableRow key={i} className="bg-muted/30">
                    <TableCell className="pl-14">
                      <TituloCompra l={l} acoes={juntos ? 'obs' : 'todas'} />
                      <div className="flex gap-3 text-xs text-muted-foreground">{l.de_quem && <span>{l.de_quem}</span>}<span><Quando l={l} /></span><NoMapa local={l.local} /></div>
                    </TableCell>
                    {meses.map(m => <TableCell key={m} className="text-right tabular-nums">{m === l.fatura ? inteiro(l.valor) : ''}</TableCell>)}
                    <TableCell colSpan={2} />
                  </TableRow>
                ))}
              </Fragment>
            ))}
          </Fragment>
        ))}
        <TableRow className="border-t-2 font-medium"><TableCell>Total</TableCell>{celulas(lancs, soma(lancs), false)}</TableRow>
      </TableBody>
    </Table>
  )
}

function Colunas({ dados }: { dados: { mes: string; valor: number }[] }) {
  return (
    <ChartContainer config={{ valor: { label: 'Total' } }} className="aspect-auto h-52 w-full">
      <BarChart data={dados} margin={{ top: 20 }}>
        <XAxis dataKey="mes" tickLine={false} axisLine={{ stroke: 'var(--border)' }} tickMargin={8} />
        <ChartTooltip cursor={{ fill: 'var(--muted)' }} content={({ active, payload }) => active && payload?.[0]
          ? <Dica titulo={payload[0].payload.mes} linhas={[{ nome: '', valor: payload[0].payload.valor }]} /> : null} />
        <Bar dataKey="valor" fill="var(--serie)" maxBarSize={24} radius={[4, 4, 0, 0]} isAnimationActive={false}>
          <LabelList dataKey="valor" position="top" className="fill-foreground" formatter={v => (Number(v) ? inteiro(Number(v)) : '')} />
        </Bar>
      </BarChart>
    </ChartContainer>
  )
}

/** Gasto acumulado dia a dia: a última fatura contra a anterior. */
function Ritmo({ lancs, atual, anterior }: { lancs: Lancamento[]; atual: string; anterior?: string }) {
  const acumular = (f?: string) => {
    const l = lancs.filter(x => x.fatura === f)
    if (!l.length) return []
    const inicio = l.reduce((m, x) => (x.data < m ? x.data : m), l[0].data)
    const dias: number[] = []
    for (const x of l) dias[diasEntre(inicio, x.data)] = (dias[diasEntre(inicio, x.data)] ?? 0) + x.valor
    let total = 0
    return Array.from(dias, v => (total += v ?? 0))
  }
  const a = acumular(atual), b = acumular(anterior)
  const dados = Array.from({ length: Math.max(a.length, b.length) }, (_, i) => ({ dia: i + 1, atual: a[i], anterior: b[i] }))
  const cores = { atual: 'var(--serie)', anterior: 'var(--muted-foreground)' }
  return (
    <>
      <div className="mb-2 flex gap-4 text-muted-foreground">
        <span className="flex items-center gap-2"><span className="h-0.5 w-4" style={{ background: cores.atual }} />{nomeMes(atual)}</span>
        {anterior && <span className="flex items-center gap-2"><span className="h-0.5 w-4" style={{ background: cores.anterior }} />{nomeMes(anterior)}</span>}
      </div>
      <ChartContainer config={{ atual: { label: nomeMes(atual) } }} className="aspect-auto h-52 w-full">
        <LineChart data={dados} margin={{ top: 8, right: 8 }}>
          <CartesianGrid vertical={false} stroke="var(--border)" />
          <XAxis dataKey="dia" tickLine={false} axisLine={{ stroke: 'var(--border)' }} tickMargin={8} minTickGap={24} />
          <YAxis tickLine={false} axisLine={false} width={48} tickFormatter={v => inteiro(v)} />
          <ChartTooltip content={({ active, payload }) => active && payload?.[0] ? (
            <Dica titulo={`Dia ${payload[0].payload.dia} da fatura`} linhas={(['atual', 'anterior'] as const).filter(k => payload[0].payload[k] !== undefined)
              .map(k => ({ nome: nomeMes(k === 'atual' ? atual : anterior!), valor: payload[0].payload[k], cor: cores[k] }))} />
          ) : null} />
          <Line dataKey="anterior" stroke={cores.anterior} strokeWidth={2} dot={false} isAnimationActive={false} />
          <Line dataKey="atual" stroke={cores.atual} strokeWidth={2} dot={false} isAnimationActive={false} />
        </LineChart>
      </ChartContainer>
    </>
  )
}

const DIAS = ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom']
const TURNOS = [['Madrugada', '0h–6h'], ['Manhã', '6h–12h'], ['Tarde', '12h–18h'], ['Noite', '18h–24h']]

function DiaEHora({ lancs }: { lancs: Lancamento[] }) {
  const soma7x4 = DIAS.map(() => TURNOS.map(() => ({ valor: 0, n: 0 })))
  for (const l of lancs) {
    if (!l.momento || ehParcela(l)) continue
    const c = soma7x4[(new Date(l.momento.slice(0, 10) + 'T12:00').getDay() + 6) % 7][Math.floor(+l.momento.slice(11, 13) / 6)]
    c.valor += l.valor
    c.n++
  }
  const topo = Math.max(...soma7x4.flat().map(c => c.valor))
  if (topo <= 0) return <Vazio>Importe as faturas em OFX para ver o horário das compras.</Vazio>
  return (
    <Table>
      <TableHeader><TableRow><TableHead />{TURNOS.map(([t, h]) => <TableHead key={t} className="text-right" title={h}>{t}</TableHead>)}<TableHead className="text-right">Total</TableHead></TableRow></TableHeader>
      <TableBody>
        {soma7x4.map((linha, i) => (
          <TableRow key={DIAS[i]}>
            <TableCell className="font-medium">{DIAS[i]}</TableCell>
            {linha.map((c, j) => <TableCell key={j} className="text-right tabular-nums" style={calor(c.valor, topo)} title={`${c.n} compra(s), ${moeda(c.valor)}`}>{c.n ? inteiro(c.valor) : '–'}</TableCell>)}
            <TableCell className="text-right font-medium tabular-nums">{inteiro(linha.reduce((t, c) => t + c.valor, 0))}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}

/** Com todos juntos, completas são os meses em que todos têm fatura: só eles servem para comparar um mês com outro. */
export function Dashboards({ lancs: todos, faturas, completas = faturas, juntos = false, aviso }: { lancs: Lancamento[]; faturas: string[]; completas?: string[]; juntos?: boolean; aviso?: string }) {
  const [periodo, setPeriodo] = useState('12')
  const anos = [...new Set(faturas.map(f => f.slice(0, 4)))].reverse()
  const opcoes = [{ value: '12', label: 'Últimas 12 faturas' }, ...anos.map(a => ({ value: a, label: a }))]
  const comFatura = periodo === '12' ? faturas.slice(-12) : faturas.filter(f => f.startsWith(periodo))
  const meses = periodo === '12' ? comFatura : Array.from({ length: 12 }, (_, i) => `${periodo}-${String(i + 1).padStart(2, '0')}`)
  const lancs = todos.filter(l => comFatura.includes(l.fatura))
  const total = soma(lancs)
  const porFatura = comFatura.map(f => ({ f, v: soma(lancs.filter(l => l.fatura === f)) }))
  const maisCara = porFatura.reduce((a, b) => (b.v > a.v ? b : a))
  const atual = comFatura.filter(f => completas.includes(f)).at(-1) ?? comFatura.at(-1)!
  const anterior = completas[completas.indexOf(atual) - 1]

  const cats = [...agrupar(lancs, l => l.categoria)].map(([nome, l]) => ({ nome, l, total: soma(l) })).sort((a, b) => b.total - a.total)

  // o que mais mudou, por subtipo
  const chave = (l: Lancamento) => `${l.categoria} › ${l.subtipo}`
  const a = agrupar(todos.filter(l => l.fatura === atual), chave), b = agrupar(todos.filter(l => l.fatura === anterior), chave)
  const mudancas = [...new Set([...a.keys(), ...b.keys()])]
    .map(nome => ({ nome, d: soma(a.get(nome) ?? []) - soma(b.get(nome) ?? []) }))
    .filter(x => x.d).sort((x, y) => Math.abs(y.d) - Math.abs(x.d)).slice(0, 10).sort((x, y) => y.d - x.d)
  const maiorMudanca = Math.max(1, ...mudancas.map(m => Math.abs(m.d)))

  const lojas = [...agrupar(lancs, l => loja(l.titulo))].map(([nome, l]) => ({ nome, n: l.length, total: soma(l) })).sort((x, y) => y.total - x.total).slice(0, 10)

  // mesma loja e mesmo valor em 3 ou mais faturas, até 2 vezes em cada
  const recorrentes = [...agrupar(lancs.filter(l => !ehParcela(l)), l => `${loja(l.titulo)}|${l.valor}`).values()]
    .map(l => ({ nome: loja(l[0].titulo), valor: l[0].valor, n: l.length, fats: new Set(l.map(x => x.fatura)) }))
    .filter(r => r.fats.size >= 3 && r.n <= r.fats.size * 2).sort((x, y) => y.valor - x.valor)

  const parcelas = aVencer(todos)
  const futuro = [...new Set(parcelas.flatMap(p => p.meses))].sort().slice(0, 12)
    .map(m => ({ mes: nomeMes(m).replace('/20', '/'), valor: parcelas.reduce((t, p) => t + (p.meses.includes(m) ? p.valor : 0), 0) }))

  const numero = (titulo: string, valor: string, texto: string) => (
    <Card><CardHeader><CardDescription>{titulo}</CardDescription><CardTitle className="text-2xl font-semibold">{valor}</CardTitle></CardHeader>
      <CardContent className="text-muted-foreground">{texto}</CardContent></Card>
  )

  return (
    <div className="grid gap-4">
      <Select items={opcoes} value={periodo} onValueChange={v => v && setPeriodo(v)}>
        <SelectTrigger aria-label="Período" className="min-w-44 bg-background"><SelectValue /></SelectTrigger>
        <SelectContent>{opcoes.map(o => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}</SelectContent>
      </Select>

      {aviso && <p className="text-muted-foreground">{aviso}</p>}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {numero('Total do período', moeda(total), `${comFatura.length} fatura(s)`)}
        {numero('Média por fatura', moeda(total / comFatura.length), `${Math.round(lancs.length / comFatura.length)} lançamentos em média`)}
        {numero('Fatura mais cara', moeda(maisCara.v), nomeMes(maisCara.f))}
        {numero('Parcelas a vencer', moeda(parcelas.reduce((t, p) => t + p.total, 0)), 'depois da última fatura importada')}
      </div>

      <Quadro titulo="Mês a mês por categoria" texto="Quanto mais forte a cor, maior o gasto. Clique na categoria para ver os subtipos e no subtipo para ver as compras">
        <Matriz juntos={juntos} lancs={lancs} meses={meses} comFatura={comFatura} />
      </Quadro>

      <div className="grid gap-4 lg:grid-cols-2">
        <Quadro titulo="Total por fatura" texto="Em reais">
          <Colunas dados={meses.map(m => ({ mes: nomeMes(m).replace('/20', '/'), valor: porFatura.find(p => p.f === m)?.v ?? 0 }))} />
        </Quadro>
        <Quadro titulo="Ritmo do gasto" texto="Acumulado dia a dia desde o início da fatura. As parcelas entram no primeiro dia">
          <Ritmo lancs={todos} atual={atual} anterior={anterior} />
        </Quadro>
      </div>

      <Quadro titulo="Evolução de cada categoria" texto="Cada gráfico tem a própria escala: compare os meses dentro da categoria, não uma categoria com a outra">
        <div className="grid gap-x-8 gap-y-6 sm:grid-cols-2 lg:grid-cols-3">
          {cats.map(c => {
            const v = comFatura.map(f => soma(c.l.filter(l => l.fatura === f))), topo = Math.max(1, ...v)
            return (
              <div key={c.nome}>
                <div className="flex justify-between gap-2"><span className="font-medium">{c.nome}</span><span className="text-muted-foreground">média {moeda(c.total / comFatura.length)}</span></div>
                <div className="mt-2 flex h-24 gap-1 border-b">
                  {v.map((x, i) => (
                    <div key={comFatura[i]} className="group flex flex-1 flex-col items-center justify-end" title={`${nomeMes(comFatura[i])}: ${moeda(x)}`}>
                      <span className={`text-xs tabular-nums ${v.length > 6 && i < v.length - 1 ? 'opacity-0 group-hover:opacity-100' : ''}`}>{inteiro(x)}</span>
                      <div className="w-full max-w-6 rounded-t bg-(--serie) group-hover:brightness-90" style={{ height: `${Math.max(0, x / topo) * 72}px` }} />
                    </div>
                  ))}
                </div>
                <div className="flex gap-1 pt-1 text-xs text-muted-foreground">{comFatura.map(f => <span key={f} className="flex-1 text-center">{nomeMes(f).slice(0, 3)}</span>)}</div>
              </div>
            )
          })}
        </div>
      </Quadro>

      <div className="grid gap-4 lg:grid-cols-2">
        <Quadro titulo="O que mais mudou" texto={anterior ? `${nomeMes(atual)} comparada com ${nomeMes(anterior)}` : 'Fatura atual comparada com a anterior'}>
          {!anterior ? <Vazio>Falta uma fatura anterior para comparar.</Vazio> : (
            <ul className="grid gap-3">
              {mudancas.map(m => {
                const Icone = m.d > 0 ? TrendingUp : TrendingDown
                return (
                  <li key={m.nome}>
                    <div className="flex justify-between gap-2">
                      <span>{m.nome}</span>
                      <span className={`inline-flex items-center gap-1 whitespace-nowrap tabular-nums ${m.d > 0 ? 'text-(--sobe)' : 'text-(--desce)'}`}><Icone className="size-4" />{m.d > 0 ? '+' : '−'}{moeda(Math.abs(m.d))}</span>
                    </div>
                    <div className="mt-1 h-1.5 rounded-r" style={{ width: `${(Math.abs(m.d) / maiorMudanca) * 100}%`, background: m.d > 0 ? 'var(--sobe)' : 'var(--desce)' }} />
                  </li>
                )
              })}
            </ul>
          )}
        </Quadro>
        <Quadro titulo="Onde você mais gasta" texto="Os 10 maiores estabelecimentos do período">
          <Table>
            <TableHeader><TableRow><TableHead>Estabelecimento</TableHead><TableHead className="text-right">Vezes</TableHead><TableHead className="text-right">Média</TableHead><TableHead className="text-right">Total</TableHead></TableRow></TableHeader>
            <TableBody>{lojas.map(l => (
              <TableRow key={l.nome}><TableCell>{l.nome}</TableCell><TableCell className="text-right text-muted-foreground tabular-nums">{l.n}</TableCell>
                <TableCell className="text-right text-muted-foreground tabular-nums">{moeda(l.total / l.n)}</TableCell><TableCell className="text-right tabular-nums">{moeda(l.total)}</TableCell></TableRow>
            ))}</TableBody>
          </Table>
        </Quadro>
        <Quadro titulo="Parcelas a vencer" texto="O que já está comprometido depois da última fatura de cada cartão">
          {!parcelas.length ? <Vazio>Nenhuma parcela pendente.</Vazio> : (
            <>
              <Colunas dados={futuro} />
              <Table className="mt-3"><TableBody>{parcelas.map((p, i) => (
                <TableRow key={i}><TableCell><span className="inline-flex items-center gap-2"><IconeCartao cartao={p.cartao} /><span className="min-w-28 wrap-anywhere whitespace-normal">{p.nome}{p.obs && <span className="block text-xs text-muted-foreground">{p.obs}</span>}</span></span></TableCell><TableCell className="text-right text-muted-foreground">faltam {p.meses.length} de {moeda(p.valor)}</TableCell><TableCell className="text-right tabular-nums">{moeda(p.total)}</TableCell></TableRow>
              ))}</TableBody></Table>
            </>
          )}
        </Quadro>
        <div className="grid content-start gap-4">
          <Quadro titulo="Cobranças que se repetem" texto="Mesmo lugar e mesmo valor em 3 ou mais faturas, como assinaturas e planos">
            {!recorrentes.length ? <Vazio>Nenhuma encontrada neste período.</Vazio> : (
              <Table><TableBody>{recorrentes.map(r => (
                <TableRow key={r.nome + r.valor}><TableCell>{r.nome}</TableCell>
                  <TableCell className="text-right text-muted-foreground">{r.fats.size} faturas{r.fats.has(atual) ? '' : `, fora de ${nomeMes(atual)}`}</TableCell>
                  <TableCell className="text-right tabular-nums">{moeda(r.valor)}</TableCell></TableRow>
              ))}</TableBody></Table>
            )}
          </Quadro>
          <Quadro titulo="Quando você gasta" texto="Em reais, por dia da semana e período. Sem contar parcelas">
            <DiaEHora lancs={lancs} />
          </Quadro>
        </div>
      </div>
    </div>
  )
}
