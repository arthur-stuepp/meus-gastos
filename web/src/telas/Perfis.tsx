import { useState, type FormEvent } from 'react'
import { UserPlus } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { api, type Perfil } from '@/lib/gastos'

export function ModalPerfis({ perfis, fechar, mudou }: { perfis: Perfil[]; fechar: () => void; mudou: (abrir?: number) => Promise<void> }) {
  const [nome, setNome] = useState('')

  async function criar(e: FormEvent) {
    e.preventDefault()
    try {
      const { id } = await api<{ id: number }>('perfis', { nome })
      await mudou(id)
      toast.success(`Perfil ${nome.trim()} criado`)
      fechar()
    } catch (err) {
      toast.error((err as Error).message)
    }
  }
  async function ativar(p: Perfil, ativo: boolean) {
    try {
      await api('perfis/ativo', { perfil: p.id, ativo })
      await mudou()
    } catch (err) {
      toast.error((err as Error).message)
    }
  }
  return (
    <Dialog open onOpenChange={aberto => !aberto && fechar()}>
      <DialogContent className="gap-5 sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Perfis</DialogTitle>
          <DialogDescription>Cada pessoa tem as próprias faturas. Perfil inativo some da lista, mas nada é apagado.</DialogDescription>
        </DialogHeader>
        <form onSubmit={criar} className="grid gap-2">
          <Label htmlFor="nome">Novo perfil</Label>
          <div className="flex gap-2">
            <Input id="nome" value={nome} onChange={e => setNome(e.target.value)} placeholder="Nome da pessoa" required maxLength={40} autoComplete="off" autoFocus />
            <Button type="submit"><UserPlus /> Criar</Button>
          </div>
        </form>
        {perfis.length > 0 && (
          <ul className="max-h-72 divide-y overflow-y-auto rounded-lg border">
            {perfis.map(p => (
              <li key={p.id} className="flex items-center gap-3 p-3">
                <span className={`grid size-9 shrink-0 place-items-center rounded-full font-medium ${p.ativo ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground'}`} aria-hidden>{p.nome[0].toUpperCase()}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{p.nome}</span>
                  <span className="text-xs text-muted-foreground">{p.ativo ? 'Ativo' : 'Inativo'}</span>
                </span>
                <Switch checked={!!p.ativo} onCheckedChange={v => ativar(p, v)} aria-label={`Perfil ${p.nome} ativo`} />
              </li>
            ))}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  )
}
