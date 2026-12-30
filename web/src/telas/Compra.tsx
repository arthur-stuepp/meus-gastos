import { createContext, useContext, useState } from 'react'
import { MapPin, Pencil } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { api, dataBr, ehParcela, type Lancamento, type Local } from '@/lib/gastos'

/** Abre o modal que troca o nome de um lugar. Fornecido pelo App. */
export const EditarLocal = createContext<(l: Local) => void>(() => {})

const nomeLocal = (l: Local) => (l.editado && l.nome) || (l.tipo?.endsWith('HOME') ? 'Em casa' : l.tipo?.endsWith('WORK') ? 'No trabalho' : l.nome || (l.tipo === 'trajeto' ? 'No caminho' : 'Ver local'))

export function NoMapa({ local }: { local: Local | null }) {
  const editar = useContext(EditarLocal)
  if (!local) return null
  const url = `https://www.google.com/maps/search/?api=1&query=${local.lat},${local.lon}${local.place_id ? `&query_place_id=${local.place_id}` : ''}`
  return (
    <span className="inline-flex max-w-72 items-center gap-1 text-muted-foreground">
      <a href={url} target="_blank" rel="noreferrer" title={`${local.nome ? `${local.nome}${local.editado ? '' : ' (aproximado)'}. ` : ''}Onde você estava na hora da compra. Abre no Google Maps`}
        className="inline-flex min-w-0 items-center gap-1 underline-offset-4 hover:text-foreground hover:underline">
        <MapPin className="size-3.5 shrink-0" /><span className="truncate">{nomeLocal(local)}</span>
      </a>
      <button type="button" aria-label={`Editar o local ${nomeLocal(local)}`} title="Editar o nome do local" onClick={() => editar(local)}
        className="shrink-0 rounded p-1 opacity-60 hover:bg-muted hover:text-foreground hover:opacity-100"><Pencil className="size-3" /></button>
    </span>
  )
}

export function ModalLocal({ perfil, local, fechar, mudou }: { perfil: number; local: Local; fechar: () => void; mudou: () => Promise<unknown> }) {
  const [nome, setNome] = useState(local.nome ?? '')
  const [salvando, setSalvando] = useState(false)
  async function salvar(novo: string) {
    setSalvando(true)
    try {
      const { compras } = await api<{ compras: number }>('local', { perfil, lat: local.lat, lon: local.lon, place_id: local.place_id, nome: novo })
      await mudou()
      toast.success(novo ? `Local alterado em ${compras} lançamento(s)` : 'Voltou ao nome automático')
      fechar()
    } catch (e) {
      toast.error((e as Error).message)
      setSalvando(false)
    }
  }
  return (
    <Dialog open onOpenChange={aberto => !aberto && fechar()}>
      <DialogContent>
        <form className="grid gap-4" onSubmit={e => { e.preventDefault(); if (nome.trim()) salvar(nome.trim()) }}>
          <DialogHeader>
            <DialogTitle>Editar local</DialogTitle>
            <DialogDescription>O nome vale para todas as compras feitas neste mesmo lugar, inclusive as próximas.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-2">
            <Label htmlFor="nome-local">Nome do local</Label>
            <Input id="nome-local" autoFocus maxLength={80} value={nome} onChange={e => setNome(e.target.value)} placeholder="Ex.: Shopping do centro" />
          </div>
          <DialogFooter>
            {local.editado && <Button type="button" variant="ghost" className="sm:mr-auto" disabled={salvando} onClick={() => salvar('')}>Voltar ao automático</Button>}
            <Button type="button" variant="outline" onClick={fechar}>Cancelar</Button>
            <Button type="submit" disabled={salvando || !nome.trim()}>Salvar</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

export function Quando({ l }: { l: Lancamento }) {
  return (
    <>
      {dataBr((!ehParcela(l) && l.momento) || l.data)}
      {ehParcela(l) && l.momento && <div className="text-xs text-muted-foreground">comprado em {dataBr(l.momento)}</div>}
    </>
  )
}
