import { useEffect, useState } from 'react'
import { ChartColumn, FileText, LayoutDashboard, ListChecks, MapPin, Monitor, Moon, RefreshCw, Sun, Upload, Users, Wallet } from 'lucide-react'
import { useTheme } from 'next-themes'
import { toast } from 'sonner'
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Toaster } from '@/components/ui/sonner'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { api, ErroApi, juntar, mesesProprios, nomeMes, type Grupo, type Arquivo, type Lancamento, type Local, type Perfil, type Regras } from '@/lib/gastos'
import { EditarLocal, ModalLocal } from '@/telas/Compra'
import { Comparar } from '@/telas/Comparar'
import { Dashboards } from '@/telas/Dashboards'
import { ModalImportar, TelaFaturas } from '@/telas/Faturas'
import { CartaoLinhaDoTempo } from '@/telas/LinhaDoTempo'
import { Lugares } from '@/telas/Lugares'
import { Painel } from '@/telas/Painel'
import { ModalPerfis } from '@/telas/Perfis'
import { ModalObservacao, ModalTransferir, Observar, TelaTransferencias, Transferir } from '@/telas/Transferir'
import { ModalRegra, TelaRegras, type Edicao } from '@/telas/Regras'

type Visao = 'perfil' | 'juntos' | 'comparar'
const falhou = (e: unknown) => { toast.error((e as Error).message) }
const reclassificados = (n: number) => toast.success(n ? `${n} lançamento(s) reclassificado(s)` : 'Tudo certo, nenhum lançamento mudou de categoria')

export default function App() {
  const [perfis, setPerfis] = useState<Perfil[]>()
  const [perfilId, setPerfilId] = useState<number>()
  const [lancs, setLancs] = useState<Lancamento[]>([])
  const [arquivos, setArquivos] = useState<Arquivo[]>([])
  const [regras, setRegras] = useState<Regras>()
  const [fatura, setFatura] = useState('')
  const [cartaoEscolhido, setCartao] = useState('')
  const [aba, setAba] = useState('painel')
  const [visaoEscolhida, setVisao] = useState<Visao>('perfil')
  const [todosLancs, setTodosLancs] = useState<Record<number, Lancamento[]>>()
  const [modal, setModal] = useState<'perfis' | 'importar'>()
  const [local, setLocal] = useState<Local>()
  const [observando, setObservando] = useState<Lancamento>()
  const [transferindo, setTransferindo] = useState<Lancamento>()
  const [edicao, setEdicao] = useState<Edicao>()
  const [confirma, setConfirma] = useState<{ titulo: string; texto: string; acao: () => unknown }>()

  const ativos = perfis?.filter(p => p.ativo) ?? []
  const perfil = ativos.find(p => p.id === perfilId)
  const visao = ativos.length > 1 ? visaoEscolhida : 'perfil'
  const variosPerfis = aba === 'dashboards' && visao !== 'perfil'
  // o filtro de cartão vale para Painel, Dashboards e Linha do tempo
  const cartoes = [...new Set([...arquivos, ...lancs, ...(variosPerfis ? Object.values(todosLancs ?? {}).flat() : [])].map(x => x.cartao))].sort((a, b) => a.localeCompare(b))
  const cartao = cartoes.includes(cartaoEscolhido) ? cartaoEscolhido : ''
  const opcoesCartao = [{ value: '', label: 'Todos os cartões' }, ...cartoes.map(c => ({ value: c, label: c }))]
  const doCartao = cartao ? lancs.filter(l => l.cartao === cartao) : lancs
  const faturas = [...new Set(doCartao.map(l => l.fatura))].sort()
  const atual = faturas.includes(fatura) ? fatura : faturas.at(-1)

  // a cor segue a pessoa: vem da ordem de criação, contando os inativos
  const grupos: Grupo[] = ativos.filter(p => todosLancs?.[p.id]).map(p => {
    const n = [...perfis!].sort((a, b) => a.id - b.id).findIndex(x => x.id === p.id) + 1
    return { perfil: p, cor: n <= 8 ? `var(--perfil-${n})` : 'var(--muted-foreground)', lancs: todosLancs![p.id].filter(l => !cartao || l.cartao === cartao) }
  })
  const idsAtivos = ativos.map(p => p.id).join()
  useEffect(() => {
    if (!variosPerfis) return
    let valendo = true
    Promise.all(idsAtivos.split(',').map(async id => [id, await api<Lancamento[]>(`lancamentos?perfil=${id}`)] as const))
      .then(r => { if (valendo) setTodosLancs(Object.fromEntries(r)) }).catch(falhou)
    return () => { valendo = false }
  }, [variosPerfis, idsAtivos, lancs]) // lancs muda quando algo é importado, transferido ou reclassificado

  async function carregarPerfil(id?: number) {
    const [l, a] = id ? await Promise.all([api<Lancamento[]>(`lancamentos?perfil=${id}`), api<Arquivo[]>(`arquivos?perfil=${id}`)]) : [[], []]
    if (id) localStorage.setItem('perfil', String(id))
    setPerfilId(id)
    setLancs(l)
    setArquivos(a)
  }
  async function carregarPerfis(abrir = perfilId ?? Number(localStorage.getItem('perfil'))) {
    const lista = await api<Perfil[]>('perfis')
    const ativos = lista.filter(p => p.ativo)
    await carregarPerfil((ativos.find(p => p.id === abrir) ?? ativos[0])?.id)
    setPerfis(lista)
  }
  const carregarRegras = async () => setRegras(await api<Regras>('regras'))

  useEffect(() => {
    carregarPerfis().catch(falhou)
    carregarRegras().catch(falhou)
  }, []) // eslint-disable-line

  async function salvarRegras(mudar: (r: Regras) => Pick<Regras, 'ignorar' | 'regras'>) {
    if (!regras) return false
    try {
      const { alterados } = await api<{ alterados: number }>('regras', { ...mudar(regras), versao: regras.versao })
      await Promise.all([carregarRegras(), carregarPerfil(perfilId)])
      reclassificados(alterados)
      return true
    } catch (e) {
      falhou(e)
      if (e instanceof ErroApi && e.status === 409) await carregarRegras().catch(falhou)
      return false
    }
  }
  async function reanalisar() {
    try {
      const { alterados } = await api<{ alterados: number }>('reanalisar', {})
      await Promise.all([carregarRegras(), carregarPerfil(perfilId)])
      reclassificados(alterados)
    } catch (e) { falhou(e) }
  }
  function trocarAba(v: string) {
    setAba(v)
    if (v === 'regras') carregarRegras().catch(falhou) // o arquivo pode ter sido editado no terminal
  }

  const vazio = (texto: string, botao: React.ReactNode) => (
    <Card><CardContent className="grid justify-items-center gap-4 py-12 text-muted-foreground"><p>{texto}</p>{botao}</CardContent></Card>
  )
  const botaoImportar = <Button onClick={() => setModal('importar')}><Upload /> Importar</Button>

  return (
    <EditarLocal value={setLocal}>
    <Transferir value={setTransferindo}>
    <Observar value={setObservando}>
    <div className="min-h-svh bg-muted/40 text-sm">
      <header className="border-b bg-background">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-2 px-4 py-3">
          <h1 className="mr-auto flex items-center gap-2 text-lg font-semibold">
            <span className="grid size-8 place-items-center rounded-lg bg-primary text-primary-foreground"><Wallet className="size-4" /></span>
            Controle de gastos
          </h1>
          {perfil && (
            <Select items={ativos.map(p => ({ value: p.id, label: p.nome }))} value={perfil.id} onValueChange={v => v && carregarPerfil(v).catch(falhou)}>
              <SelectTrigger aria-label="Perfil" className="min-w-32 bg-background"><SelectValue /></SelectTrigger>
              <SelectContent>{ativos.map(p => <SelectItem key={p.id} value={p.id}>{p.nome}</SelectItem>)}</SelectContent>
            </Select>
          )}
          <BotaoTema />
          <Button variant="outline" onClick={() => setModal('perfis')}><Users /> Perfis</Button>
          {perfil && botaoImportar}
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-5">
        {perfis && !perfil && vazio(perfis.length ? 'Todos os perfis estão inativos.' : 'Crie um perfil para começar.', <Button onClick={() => setModal('perfis')}><Users /> Abrir perfis</Button>)}
        {perfil && (
          <Tabs value={aba} onValueChange={trocarAba} className="gap-4">
            <div className="flex flex-wrap items-center gap-2">
              <TabsList className="mr-auto max-w-full overflow-x-auto overflow-y-hidden">
                <TabsTrigger value="painel" className="px-3"><LayoutDashboard /> Painel</TabsTrigger>
                <TabsTrigger value="dashboards" className="px-3"><ChartColumn /> Dashboards</TabsTrigger>
                <TabsTrigger value="linha" className="px-3"><MapPin /> Linha do tempo</TabsTrigger>
                <TabsTrigger value="regras" className="px-3"><ListChecks /> Regras</TabsTrigger>
                <TabsTrigger value="faturas" className="px-3"><FileText /> Faturas</TabsTrigger>
              </TabsList>
              {['painel', 'dashboards', 'linha'].includes(aba) && cartoes.length > 0 && (
                <Select items={opcoesCartao} value={cartao} onValueChange={v => setCartao(v ?? '')}>
                  <SelectTrigger aria-label="Cartão" className="bg-background"><SelectValue /></SelectTrigger>
                  <SelectContent>{opcoesCartao.map(o => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}</SelectContent>
                </Select>
              )}
              {aba === 'painel' && atual && (
                <Select items={faturas.map(f => ({ value: f, label: `Fatura de ${nomeMes(f)}` }))} value={atual} onValueChange={v => v && setFatura(v)}>
                  <SelectTrigger aria-label="Fatura" className="bg-background"><SelectValue /></SelectTrigger>
                  <SelectContent>{[...faturas].reverse().map(f => <SelectItem key={f} value={f}>Fatura de {nomeMes(f)}</SelectItem>)}</SelectContent>
                </Select>
              )}
              {aba !== 'faturas' && <Button variant="outline" onClick={reanalisar} title="Aplica as regras atuais em tudo que já foi importado"><RefreshCw /> Reanalisar</Button>}
            </div>
            <TabsContent value="painel">
              {atual ? <Painel key={`${perfil.id}|${cartao}`} regras={regras?.regras ?? []} lancs={doCartao} faturas={faturas} fatura={atual} setFatura={setFatura}
                criarRegra={t => setEdicao({ regra: { contem: t.replace(/ - (NuPay|Parcela).*/i, ''), categoria: '', subtipo: '' } })} />
                : vazio('Nenhuma fatura neste perfil ainda.', botaoImportar)}
            </TabsContent>
            <TabsContent value="dashboards">
              {ativos.length > 1 && (
                <div role="group" aria-label="Perfis nos dashboards" className="mb-4 flex flex-wrap gap-2">
                  {([['perfil', `Só ${perfil.nome}`], ['juntos', 'Todos juntos'], ['comparar', 'Comparar perfis']] as const).map(([v, nome]) => (
                    <Button key={v} variant={visao === v ? 'default' : 'outline'} aria-pressed={visao === v} onClick={() => setVisao(v)}>{nome}</Button>
                  ))}
                </div>
              )}
              {visao === 'perfil' ? (atual ? <Dashboards key={`${perfil.id}|${cartao}`} lancs={doCartao} faturas={faturas} /> : vazio('Nenhuma fatura neste perfil ainda.', botaoImportar))
                : !todosLancs ? <p className="py-6 text-center text-muted-foreground">Carregando…</p>
                : visao === 'comparar' ? <Comparar key={cartao} grupos={grupos} /> : <Juntos key={cartao} grupos={grupos} aberto={perfil.id} />}
            </TabsContent>
            <TabsContent value="linha">
              <Lugares key={`${perfil.id}|${cartao}`} perfil={perfil} lancs={doCartao} faturas={faturas} abrirFaturas={() => setAba('faturas')} />
            </TabsContent>
            <TabsContent value="regras">
              {regras && <TelaRegras regras={regras} lancs={lancs} salvar={salvarRegras} editar={setEdicao} confirmar={(titulo, texto, acao) => setConfirma({ titulo, texto, acao })} />}
            </TabsContent>
            <TabsContent value="faturas" className="grid gap-4">
              <TelaFaturas perfil={perfil} arquivos={arquivos} importar={() => setModal('importar')} excluir={(f, c) => setConfirma({
                titulo: `Excluir a fatura ${c} de ${nomeMes(f)}?`, texto: `Os lançamentos e o arquivo guardado saem do perfil ${perfil.nome}.`,
                acao: () => api('faturas/excluir', { perfil: perfil.id, fatura: f, cartao: c }).then(() => carregarPerfil(perfil.id)).catch(falhou),
              })} />
              <TelaTransferencias perfil={perfil} lancs={lancs} mudou={() => carregarPerfil(perfil.id)} />
              <CartaoLinhaDoTempo perfil={perfil} mudou={() => carregarPerfil(perfil.id)} confirmar={(titulo, texto, acao) => setConfirma({ titulo, texto, acao })} />
            </TabsContent>
          </Tabs>
        )}
      </main>

      {modal === 'perfis' && <ModalPerfis perfis={perfis ?? []} fechar={() => setModal(undefined)} mudou={carregarPerfis} />}
      {modal === 'importar' && perfil && <ModalImportar perfil={perfil} arquivos={arquivos} fechar={() => setModal(undefined)} pronto={async f => { await carregarPerfil(perfil.id); setCartao(''); setFatura(f); setAba('painel') }} />}
      {local && perfil && <ModalLocal perfil={perfil.id} local={local} fechar={() => setLocal(undefined)} mudou={() => carregarPerfil(perfil.id)} />}
      {observando && perfil && <ModalObservacao l={observando} fechar={() => setObservando(undefined)} mudou={() => carregarPerfil(perfil.id)} />}
      {transferindo && perfil && <ModalTransferir perfil={perfil} perfis={ativos} l={transferindo} fechar={() => setTransferindo(undefined)} mudou={() => carregarPerfil(perfil.id)} />}
      {edicao && regras && <ModalRegra edicao={edicao} fechar={() => setEdicao(undefined)} regras={regras} lancs={lancs} salvar={salvarRegras} />}
      <AlertDialog open={!!confirma} onOpenChange={aberto => !aberto && setConfirma(undefined)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{confirma?.titulo}</AlertDialogTitle>
            <AlertDialogDescription>{confirma?.texto}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={() => { confirma?.acao(); setConfirma(undefined) }}>Confirmar</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <Toaster position="bottom-center" />
    </div>
    </Observar>
    </Transferir>
    </EditarLocal>
  )
}

const TEMAS = [
  { valor: 'system', nome: 'igual ao do sistema', Icone: Monitor },
  { valor: 'light', nome: 'claro', Icone: Sun },
  { valor: 'dark', nome: 'escuro', Icone: Moon },
]

function BotaoTema() {
  const { theme, setTheme } = useTheme()
  const i = Math.max(0, TEMAS.findIndex(t => t.valor === theme)), { nome, Icone } = TEMAS[i], proximo = TEMAS[(i + 1) % TEMAS.length]
  const texto = `Tema ${nome}. Clique para o ${proximo.nome}`
  return <Button variant="outline" size="icon" aria-label={texto} title={texto} onClick={() => setTheme(proximo.valor)}><Icone /></Button>
}

function Juntos({ grupos, aberto }: { grupos: Grupo[]; aberto: number }) {
  const lancs = juntar(grupos, aberto), gente = grupos.filter(g => g.lancs.length)
  const faturas = [...new Set(lancs.map(l => l.fatura))].sort()
  if (!faturas.length) return <p className="py-6 text-center text-muted-foreground">Nenhuma compra para mostrar.</p>
  const faltas = gente.map(g => ({ nome: g.perfil.nome, meses: faturas.filter(f => !mesesProprios(g.lancs).includes(f)) }))
  const completas = faturas.filter(f => faltas.every(x => !x.meses.includes(f)))
  const incompletas = faltas.filter(x => x.meses.length).map(x => `${x.nome} em ${x.meses.map(nomeMes).join(', ')}`).join('; ')
  return <Dashboards lancs={lancs} faturas={faturas} completas={completas} juntos
    aviso={incompletas && `Falta a fatura de ${incompletas}. O total desses meses está incompleto.`} />
}
