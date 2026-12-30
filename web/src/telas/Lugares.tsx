import { useEffect, useState } from 'react'
import { ChevronDown, ChevronLeft, ChevronRight, House, MapPin, Route, ShoppingBag, Store } from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { agrupar, api, dataBr, ehParcela, loja, moeda, nomeMes, soma, type Lancamento, type Local, type Perfil } from '@/lib/gastos'
import { NoMapa } from '@/telas/Compra'
import { TituloCompra } from '@/telas/Transferir'
import { Mapa, type Marca } from '@/telas/Mapa'

type ComLocal = Lancamento & { local: Local; momento: string }
type Lugar = { id: string; lat: number; lon: number; nome: string; fixo: boolean; local: Local; compras: ComLocal[]; total: number }
type Visita = Local & { inicio: number; fim: number }
type Dia = { visitas: Visita[]; pontos: [number, number][] }

const metros = (a: Local, b: Local) => Math.hypot((a.lat - b.lat) * 111320, (a.lon - b.lon) * 111320 * Math.cos((a.lat * Math.PI) / 180))
const fixo = (l: Local) => (l.tipo?.endsWith('HOME') ? 'Casa' : l.tipo?.endsWith('WORK') ? 'Trabalho' : undefined)

/** Junta compras feitas no mesmo lugar. O arquivo do Google não traz nomes, então vale o das lojas. */
function lugares(compras: ComLocal[]): Lugar[] {
  const grupos: { id: string; local: Local; compras: ComLocal[] }[] = []
  // visitas primeiro: um ponto de trajeto entra no lugar conhecido mais próximo, até 80 m
  for (const c of [...compras].sort((a, b) => Number(a.local.tipo === 'trajeto') - Number(b.local.tipo === 'trajeto'))) {
    const perto = grupos.filter(g => (fixo(c.local) ? fixo(g.local) === fixo(c.local) : c.local.place_id && g.local.place_id === c.local.place_id)
      || (c.local.tipo === 'trajeto' && metros(g.local, c.local) <= 80)).sort((a, b) => metros(a.local, c.local) - metros(b.local, c.local))[0]
    if (perto) perto.compras.push(c)
    else grupos.push({ id: `${c.local.lat},${c.local.lon}`, local: c.local, compras: [c] })
  }
  return grupos.map(g => {
    const presenciais = g.compras.filter(c => !/nupay/i.test(c.titulo))
    const nomes = [...agrupar(presenciais.length ? presenciais : g.compras, c => loja(c.titulo))].map(([nome, l]) => ({ nome, v: soma(l) })).sort((a, b) => b.v - a.v)
    const nome = g.compras.find(c => c.local.editado)?.local.nome ?? fixo(g.local) ?? (presenciais.length ? '' : 'Compra online: ') + nomes.slice(0, 2).map(n => n.nome).join(', ') + (nomes.length > 2 ? ` e mais ${nomes.length - 2}` : '')
    return { ...g, lat: g.local.lat, lon: g.local.lon, nome, fixo: !!fixo(g.local), total: soma(g.compras) }
  }).sort((a, b) => b.total - a.total)
}

const hora = (t: number) => new Date(t * 1000).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' })

function PorDia({ perfil, lancs, compras, todos, dia, setDia }: { perfil: Perfil; lancs: Lancamento[]; compras: ComLocal[]; todos: Lugar[]; dia: string; setDia: (d: string) => void }) {
  const [dados, setDados] = useState<Dia>({ visitas: [], pontos: [] })
  const [ativo, setAtivo] = useState<string>()
  useEffect(() => { setAtivo(undefined) }, [perfil.id, dia])
  useEffect(() => {
    let vale = true
    api<Dia>(`dia?perfil=${perfil.id}&dia=${dia}`).then(d => vale && setDados(d)).catch(e => toast.error(e.message))
    return () => { vale = false }
  }, [perfil.id, dia, lancs]) // lancs: recarrega quando um local é editado

  const dias = [...new Set(compras.map(c => c.momento.slice(0, 10)))].sort()
  const antes = dias.filter(d => d < dia).at(-1), depois = dias.find(d => d > dia)
  // a mesma compra parcelada aparece em várias faturas; no dia ela conta uma vez
  const doDia = [...new Map(compras.filter(c => c.momento.startsWith(dia)).map(c => [ehParcela(c) ? loja(c.titulo) + c.momento : c, c])).values()]
  const nomeDe = (v: Visita) => (v.editado && v.nome) || fixo(v) || todos.find(l => v.place_id && l.local.place_id === v.place_id)?.nome
  const linhas = [
    ...dados.visitas.map((v, i) => ({ id: `v${i}`, quando: `${dia} ${hora(v.inicio)}`, ordem: v.inicio, visita: v, compra: undefined })),
    ...doDia.map((c, i) => ({ id: `c${i}`, quando: c.momento, ordem: Date.parse(c.momento.replace(' ', 'T') + ':59-03:00') / 1000, visita: undefined, compra: c })),
  ].sort((a, b) => a.ordem - b.ordem)
  const marcas: Marca[] = linhas.map(l => l.visita
    ? { id: l.id, lat: l.visita.lat, lon: l.visita.lon, raio: 6, dica: `${nomeDe(l.visita) ?? 'Lugar visitado'}, ${hora(l.visita.inicio)} às ${hora(l.visita.fim)}` }
    : { id: l.id, lat: l.compra!.local.lat, lon: l.compra!.local.lon, raio: 11, dica: `${loja(l.compra!.titulo)}: ${moeda(l.compra!.valor)}` })

  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_24rem]">
      <Mapa marcas={marcas} caminho={dados.pontos} ativo={ativo} escolher={setAtivo} />
      <Card className="min-w-0 lg:max-h-[70vh]">
        <CardHeader>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="icon" aria-label="Dia anterior com compra" disabled={!antes} onClick={() => antes && setDia(antes)}><ChevronLeft /></Button>
            <Input type="date" aria-label="Dia" value={dia} onChange={e => e.target.value && setDia(e.target.value)} />
            <Button variant="outline" size="icon" aria-label="Próximo dia com compra" disabled={!depois} onClick={() => depois && setDia(depois)}><ChevronRight /></Button>
          </div>
          <CardDescription>{doDia.length} compra(s), {moeda(soma(doDia))}. As setas pulam para o dia com compra.</CardDescription>
        </CardHeader>
        <CardContent className="overflow-y-auto">
          {!linhas.length && <p className="text-muted-foreground">Nada registrado neste dia.</p>}
          <ol className="ml-2 border-l">
            {linhas.map(l => (
              <li key={l.id} className="relative pb-3 pl-6">
                <span className={`absolute top-0.5 -left-2.5 grid size-5 place-items-center rounded-full ${l.compra ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground'}`}>
                  {l.compra ? <ShoppingBag className="size-3" /> : fixo(l.visita) ? <House className="size-3" /> : <MapPin className="size-3" />}
                </span>
                <button className={`w-full rounded text-left ${ativo === l.id ? 'font-medium' : ''}`} onClick={() => setAtivo(l.id)}>
                  {l.compra
                    ? <span className="flex justify-between gap-2"><TituloCompra l={l.compra} /><span className="tabular-nums">{moeda(l.compra.valor)}</span></span>
                    : <span>{nomeDe(l.visita) ?? 'Lugar visitado'}</span>}
                </button>
                <div className="flex gap-3 text-xs text-muted-foreground">
                  {l.compra ? <span>{l.quando.slice(11)}, {l.compra.categoria}</span> : <><span>{hora(l.visita.inicio)} às {hora(l.visita.fim)}</span><NoMapa local={l.visita} /></>}
                </div>
              </li>
            ))}
          </ol>
        </CardContent>
      </Card>
    </div>
  )
}

export function Lugares({ perfil, lancs, faturas, abrirFaturas }: { perfil: Perfil; lancs: Lancamento[]; faturas: string[]; abrirFaturas: () => void }) {
  const [modo, setModo] = useState('lugar')
  const [fatura, setFatura] = useState('todas')
  const [fixos, setFixos] = useState(false)
  const [ativo, setAtivo] = useState<string>()
  const [diaEscolhido, setDia] = useState<string>()

  const compras = lancs.filter((l): l is ComLocal => !!l.local && !!l.momento)
  if (!compras.length) {
    return (
      <Card><CardContent className="grid justify-items-center gap-4 py-12 text-muted-foreground">
        <p>Para ver os gastos no mapa, importe as faturas em OFX e a Linha do Tempo do Google Maps.</p>
        <Button onClick={abrirFaturas}>Ir para Faturas</Button>
      </CardContent></Card>
    )
  }
  const todos = lugares(compras)
  const doPeriodo = lugares(compras.filter(c => fatura === 'todas' || c.fatura === fatura))
  const lista = doPeriodo.filter(l => fixos || !l.fixo)
  const escondido = soma(doPeriodo.filter(l => l.fixo).flatMap(l => l.compras))
  const topo = Math.max(1, ...lista.map(l => l.total))
  const marcas = lista.map(l => ({ id: l.id, lat: l.lat, lon: l.lon, raio: 6 + Math.sqrt(Math.max(0, l.total) / topo) * 22, dica: `${l.nome}: ${moeda(l.total)}` }))
  const dia = diaEscolhido ?? compras.map(c => c.momento.slice(0, 10)).sort().at(-1)!
  const opcoes = [{ value: 'todas', label: 'Todas as faturas' }, ...[...faturas].reverse().map(f => ({ value: f, label: `Fatura de ${nomeMes(f)}` }))]

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center gap-4">
        <Tabs value={modo} onValueChange={setModo}>
          <TabsList><TabsTrigger value="lugar" className="px-3"><Store /> Por lugar</TabsTrigger><TabsTrigger value="dia" className="px-3"><Route /> Por dia</TabsTrigger></TabsList>
        </Tabs>
        {modo === 'lugar' && (
          <>
            <Select items={opcoes} value={fatura} onValueChange={v => { if (v) { setFatura(v); setAtivo(undefined) } }}>
              <SelectTrigger aria-label="Fatura" className="min-w-44 bg-background"><SelectValue /></SelectTrigger>
              <SelectContent>{opcoes.map(o => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}</SelectContent>
            </Select>
            <Label className="flex items-center gap-2 font-normal"><Switch checked={fixos} onCheckedChange={v => { setFixos(v); setAtivo(undefined) }} /> Mostrar casa e trabalho</Label>
          </>
        )}
      </div>

      {modo === 'dia' ? <PorDia perfil={perfil} lancs={lancs} compras={compras} todos={todos} dia={dia} setDia={setDia} /> : (
        <div className="grid gap-4 lg:grid-cols-[1fr_24rem]">
          <Mapa marcas={marcas} ativo={ativo} escolher={setAtivo} />
          <Card className="min-w-0 lg:max-h-[70vh]">
            <CardHeader>
              <CardTitle>Gastos por lugar <Badge variant="secondary">{lista.length}</Badge></CardTitle>
              <CardDescription>
                {moeda(soma(lista.flatMap(l => l.compras)))}. É onde você estava ao pagar, então compra online aparece onde foi feita.
                {!fixos && escondido > 0 && ` Casa e trabalho somam ${moeda(escondido)}, em geral compras online.`}
              </CardDescription>
            </CardHeader>
            <CardContent className="overflow-y-auto">
              <ul className="divide-y">
                {lista.map(l => (
                  <li key={l.id} className="py-2">
                    <button className="flex w-full items-start gap-1 rounded text-left" aria-expanded={ativo === l.id} onClick={() => setAtivo(ativo === l.id ? undefined : l.id)}>
                      {ativo === l.id ? <ChevronDown className="mt-0.5 size-4 shrink-0" /> : <ChevronRight className="mt-0.5 size-4 shrink-0" />}
                      <span className="min-w-0 flex-1 font-medium">{l.nome}<span className="block text-xs font-normal text-muted-foreground">{l.compras.length} lançamento(s)</span></span>
                      <span className="tabular-nums">{moeda(l.total)}</span>
                    </button>
                    {ativo === l.id && (
                      <div className="mt-2 grid gap-2 pl-5">
                        <NoMapa local={l.local} />
                        {[...l.compras].sort((a, b) => b.momento.localeCompare(a.momento)).map((c, i) => (
                          <div key={i} className="flex justify-between gap-2">
                            <span className="min-w-0"><TituloCompra l={c} acoes="todas" />
                              <button className="block text-xs text-muted-foreground underline-offset-4 hover:underline" title="Ver este dia na linha do tempo"
                                onClick={() => { setDia(c.momento.slice(0, 10)); setModo('dia') }}>{dataBr(c.momento)}</button>
                            </span>
                            <span className="tabular-nums">{moeda(c.valor)}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  )
}
