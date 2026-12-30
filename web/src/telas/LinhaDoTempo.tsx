import { useEffect, useRef, useState } from 'react'
import { Tag, Trash2, Upload } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { api, type LinhaDoTempo, type Perfil } from '@/lib/gastos'

type Segmento = {
  startTime: string; endTime: string
  visit?: { topCandidate?: { placeId?: string; semanticType?: string; placeLocation?: { latLng?: string } } }
  timelinePath?: { point: string; time: string }[]
}
const segundos = (t: string) => Math.floor(Date.parse(t) / 1000)
const latLon = (t = '') => t.split(',').map(parseFloat) // "-15.79°, -47.88°"
const valido = (n: number[]) => n.every(Number.isFinite)

/** Fica só com lugares e trajeto. O resto do arquivo (sinais brutos, perfil) nem sai do navegador. */
function extrair(texto: string) {
  let segmentos: Segmento[] | undefined
  try { segmentos = JSON.parse(texto).semanticSegments } catch { /* tratado abaixo */ }
  if (!Array.isArray(segmentos)) throw new Error('Esse arquivo não é a Linha do Tempo exportada do Android')
  const visitas: unknown[][] = [], pontos: number[][] = []
  for (const s of segmentos) {
    const c = s.visit?.topCandidate
    if (c) {
      const n = [segundos(s.startTime), segundos(s.endTime), ...latLon(c.placeLocation?.latLng)]
      if (n.length === 4 && valido(n)) visitas.push([...n, c.placeId ?? null, c.semanticType ?? null])
    }
    for (const p of s.timelinePath ?? []) {
      const n = [segundos(p.time), ...latLon(p.point)]
      if (n.length === 3 && valido(n)) pontos.push(n)
    }
  }
  return { visitas, pontos }
}

export function CartaoLinhaDoTempo({ perfil, mudou, confirmar }: {
  perfil: Perfil; mudou: () => Promise<void>; confirmar: (titulo: string, texto: string, acao: () => unknown) => void
}) {
  const [dados, setDados] = useState<LinhaDoTempo>()
  const [lendo, setLendo] = useState(false)
  const [buscando, setBuscando] = useState(0)
  const campo = useRef<HTMLInputElement>(null)
  const carregar = () => api<LinhaDoTempo>(`linha-do-tempo?perfil=${perfil.id}`).then(setDados).catch(e => toast.error(e.message))
  useEffect(() => { carregar() }, [perfil.id]) // eslint-disable-line

  async function importar(arquivo?: File) {
    if (!arquivo) return
    setLendo(true)
    try {
      const { visitas } = await api<{ visitas: number }>('linha-do-tempo', { perfil: perfil.id, ...extrair(await arquivo.text()) })
      await Promise.all([carregar(), mudou()])
      toast.success(`${visitas.toLocaleString('pt-BR')} lugares importados`)
    } catch (e) {
      toast.error((e as Error).message)
    }
    setLendo(false)
  }
  async function buscarNomes() {
    try {
      let faltam = dados!.regioes
      while (faltam > 0) {
        setBuscando(faltam)
        faltam = (await api<{ faltam: number }>('baixar-regiao', { perfil: perfil.id })).faltam
      }
      toast.success('Nomes dos lugares atualizados')
    } catch (e) {
      toast.error((e as Error).message)
    }
    setBuscando(0)
    await Promise.all([carregar(), mudou()]).catch(e => toast.error(e.message))
  }
  const dia = (t: number) => new Date(t * 1000).toLocaleDateString('pt-BR')
  return (
    <Card>
      <CardHeader>
        <CardTitle>Linha do Tempo do Google Maps</CardTitle>
        <CardDescription>Mostra onde você estava na hora de cada compra. Só funciona nas faturas importadas em OFX.</CardDescription>
        <CardAction>
          <Button onClick={() => campo.current?.click()} disabled={lendo}><Upload /> {lendo ? 'Lendo…' : 'Importar JSON'}</Button>
          <input ref={campo} type="file" accept=".json" className="hidden" aria-label="Arquivo da Linha do Tempo" onChange={e => { importar(e.target.files?.[0]); e.target.value = '' }} />
        </CardAction>
      </CardHeader>
      <CardContent>
        {dados?.inicio && dados.fim ? (
          <div className="flex flex-wrap items-center gap-2">
            <span className="mr-auto">{dados.visitas.toLocaleString('pt-BR')} lugares, de {dia(dados.inicio)} a {dia(dados.fim)}</span>
            {dados.regioes > 0 && (
              <Button variant="outline" size="sm" disabled={buscando > 0} onClick={buscarNomes}
                title="Baixa do OpenStreetMap a lista de lugares de cada região inteira (uns 20 km). Os pontos onde você esteve não são enviados">
                <Tag /> {buscando ? `Baixando, faltam ${buscando}` : `Baixar nomes de ${dados.regioes} região(ões)`}
              </Button>
            )}
            <Button variant="ghost" size="sm" disabled={buscando > 0} onClick={() => confirmar('Apagar os lugares guardados?', `As compras de ${perfil.nome} deixam de mostrar o local. As faturas não mudam.`,
              () => api('linha-do-tempo/apagar', { perfil: perfil.id }).then(() => Promise.all([carregar(), mudou()])).catch(e => toast.error(e.message)))}><Trash2 /> Apagar lugares</Button>
          </div>
        ) : <p className="text-muted-foreground">No Android: Configurações › Local › Serviços de localização › Linha do Tempo › Exportar dados. Fica guardado só neste computador.</p>}
      </CardContent>
    </Card>
  )
}
