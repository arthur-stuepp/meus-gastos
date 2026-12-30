import { useEffect, useRef } from 'react'
import { Maximize } from 'lucide-react'
import L from 'leaflet'
import { Button } from '@/components/ui/button'
import 'leaflet/dist/leaflet.css'

export type Marca = { id: string; lat: number; lon: number; raio: number; dica: string }

/** Mapa do OpenStreetMap. Abre na região (60 km) da primeira marca. `caminho` desenha o trajeto; `ativo` destaca e aproxima uma marca. */
export function Mapa({ marcas, caminho, ativo, escolher }: {
  marcas: Marca[]; caminho?: [number, number][]; ativo?: string; escolher: (id: string) => void
}) {
  const caixa = useRef<HTMLDivElement>(null)
  const mapa = useRef<L.Map>(null)
  const camada = useRef<L.LayerGroup>(null)
  const circulos = useRef(new Map<string, L.CircleMarker>())
  const aoEscolher = useRef(escolher)
  useEffect(() => { aoEscolher.current = escolher })

  useEffect(() => {
    const m = L.map(caixa.current!, { zoomSnap: 0.5 }).setView([-14.2, -51.9], 4)
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19, attribution: '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a>',
    }).addTo(m)
    mapa.current = m
    camada.current = L.layerGroup().addTo(m)
    return () => { m.remove() }
  }, [])

  function enquadrar(quais: Marca[]) {
    const limites = [...quais.map(x => [x.lat, x.lon] as [number, number]), ...(caminho ?? [])]
    if (limites.length) mapa.current!.fitBounds(L.latLngBounds(limites), { padding: [40, 40], maxZoom: 16, animate: false })
  }
  const desenho = JSON.stringify([marcas, caminho])
  useEffect(() => {
    camada.current!.clearLayers()
    circulos.current.clear()
    if (caminho?.length) L.polyline(caminho, { color: 'var(--serie)', weight: 3, opacity: 0.6, interactive: false }).addTo(camada.current!)
    for (const x of [...marcas].sort((a, b) => b.raio - a.raio)) { // menores por cima
      const dica = document.createElement('span')
      dica.textContent = x.dica
      const c = L.circleMarker([x.lat, x.lon], { radius: x.raio, color: '#fff', weight: 2, fillColor: 'var(--serie)', fillOpacity: 0.7 })
        .bindTooltip(dica).on('click', () => aoEscolher.current(x.id)).addTo(camada.current!)
      circulos.current.set(x.id, c)
    }
    const perto = marcas.filter(x => L.latLng(x.lat, x.lon).distanceTo([marcas[0].lat, marcas[0].lon]) < 60000)
    enquadrar(caminho ? marcas : perto)
  }, [desenho]) // eslint-disable-line

  useEffect(() => {
    for (const [id, c] of circulos.current) c.setStyle({ fillColor: id === ativo ? 'var(--sobe)' : 'var(--serie)', fillOpacity: id === ativo ? 0.9 : 0.7 })
    const c = ativo ? circulos.current.get(ativo) : undefined
    if (c) {
      mapa.current!.setView(c.getLatLng(), Math.max(15, mapa.current!.getZoom()), { animate: false })
      c.openTooltip()
    }
  }, [ativo, desenho])

  return (
    <div className="relative isolate">
      <div ref={caixa} className="mapa isolate h-[60vh] min-h-80 w-full rounded-lg border lg:h-[70vh]" role="application" aria-label="Mapa dos gastos" />
      <Button variant="secondary" size="sm" className="absolute top-3 right-3 z-10 shadow" onClick={() => enquadrar(marcas)}><Maximize /> Ver tudo</Button>
    </div>
  )
}
