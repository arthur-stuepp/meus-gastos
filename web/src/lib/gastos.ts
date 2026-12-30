export type Perfil = { id: number; nome: string; ativo: number }
export type Local = { lat: number; lon: number; place_id: string | null; tipo: string | null; nome?: string | null; editado?: boolean }
export type LinhaDoTempo = { visitas: number; regioes: number; inicio: number | null; fim: number | null }
/** Parte da compra que passou de um perfil para outro. O valor do lançamento já é só a parte deste perfil. */
export type Transferencia = { id: number; de: string; para: string; para_id: number; percentual: number; cheio: number; recebida: boolean }
export type Lancamento = { id: number; transferencia: Transferencia | null; local: Local | null; fatura: string; cartao: string; data: string; momento: string | null; titulo: string; valor: number; categoria: string; subtipo: string; obs: string | null; titular?: string; de_quem?: string }
export type Regra = { contem: string; categoria: string; subtipo: string; assinatura?: boolean }
export type Regras = { ignorar: string[]; regras: Regra[]; versao: string }
export type Arquivo = { fatura: string; cartao: string; nome: string; lancamentos: number; total: number }

export class ErroApi extends Error {
  status: number
  constructor(msg: string, status: number) {
    super(msg)
    this.status = status
  }
}

export async function api<T>(rota: string, dados?: unknown): Promise<T> {
  const r = await fetch('/api/' + rota, dados === undefined ? undefined : {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(dados),
  })
  const j = await r.json()
  if (!r.ok) throw new ErroApi(j.erro, r.status)
  return j
}

const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez']
export const nomeMes = (f: string) => `${MESES[Number(f.slice(5)) - 1]}/${f.slice(0, 4)}`
export const somarMes = (f: string, n: number) => new Date(Date.UTC(+f.slice(0, 4), +f.slice(5) - 1 + n, 1)).toISOString().slice(0, 7)
// '2026-01-31' ou '2026-01-31 10:00'
export function dataBr(d: string) {
  const [dia, hora] = d.split(' ')
  return dia.split('-').reverse().join('/') + (hora ? ` ${hora}` : '')
}
export const ehParcela = (l: Lancamento) => /parcela \d+\/\d+/i.test(l.titulo)
export const moeda = (c: number) => (c / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
export const soma = (l: Lancamento[]) => l.reduce((t, x) => t + x.valor, 0)

export const loja = (t: string) => t.replace(/ - (NuPay|Parcela).*/i, '').replace(/\*Or\d+$/i, '')

export function agrupar<T>(lista: T[], chave: (x: T) => string) {
  const g = new Map<string, T[]>()
  for (const x of lista) g.set(chave(x), [...(g.get(chave(x)) ?? []), x])
  return g
}

// Mesma comparação do app.py: sem acento, maiúscula ou pontuação; o texto mais longo vence.
export const normalizar = (t: string) =>
  t.toLowerCase().normalize('NFD').replace(/\p{Mn}/gu, '').replace(/[^a-z0-9]+/g, ' ').trim()

export function regraDe(titulo: string, regras: Regra[]) {
  const t = normalizar(titulo)
  let melhor: Regra | undefined
  for (const r of regras) {
    if (t.includes(normalizar(r.contem)) && normalizar(r.contem).length > (melhor ? normalizar(melhor.contem).length : 0)) melhor = r
  }
  return melhor
}

export const semRegra = (lancs: Lancamento[]) =>
  [...agrupar(lancs.filter(l => l.categoria === 'Sem regra'), l => l.titulo)]
    .map(([titulo, l]) => ({ titulo, vezes: l.length, total: soma(l), cartoes: [...new Set(l.map(x => x.cartao))], obs: [...new Set(l.flatMap(x => x.obs ?? []))], compras: l.map(x => ({ quando: dataBr(x.momento ?? x.data), local: x.local })) }))
    .sort((a, b) => b.total - a.total)

export type Assinatura = { nome: string; marcada: boolean; lancs: Lancamento[] }

/** Regras marcadas como assinatura e, no que sobrar, a mesma loja com o mesmo valor
 *  uma única vez por fatura em 3 ou mais faturas. Parcelas ficam de fora. */
export function assinaturas(lancs: Lancamento[], regras: Regra[]): Assinatura[] {
  const marcadas: Lancamento[] = [], resto: Lancamento[] = []
  for (const l of lancs) if (!ehParcela(l)) (regraDe(l.titulo, regras)?.assinatura ? marcadas : resto).push(l)
  // duas palavras bastam: "Plano NuCel" e "Plano NuCel 25GB" são a mesma conta
  const chave = (l: Lancamento) => `${normalizar(loja(l.titulo)).split(' ').slice(0, 2).join(' ')}|${l.valor}`
  return [
    ...[...agrupar(marcadas, l => `${l.categoria}|${l.subtipo}`).values()].map(g => ({ nome: g[0].subtipo, marcada: true, lancs: g })),
    ...[...agrupar(resto, chave).values()].filter(g => g[0].valor > 0 && g.length >= 3 && new Set(g.map(l => l.fatura)).size === g.length)
      .map(g => ({ nome: loja(g[0].titulo), marcada: false, lancs: g })),
  ]
}

// ---------- vários perfis ----------

export type Grupo = { perfil: Perfil; cor: string; lancs: Lancamento[] }

/** Meses em que a pessoa tem fatura própria. O que ela só recebeu de outro perfil não conta. */
export const mesesProprios = (lancs: Lancamento[]) => [...new Set(lancs.filter(l => !l.transferencia?.recebida).map(l => l.fatura))].sort()

/** Todos os perfis numa lista só. As partes de uma compra dividida voltam a ser uma compra.
 *  O local fica só nas compras do perfil aberto, porque é nele que a edição do local grava. */
export function juntar(grupos: Grupo[], aberto: number): Lancamento[] {
  const porId = new Map<number, Lancamento>()
  for (const { perfil, lancs } of grupos) {
    for (const l of lancs) {
      const outra = porId.get(l.id)
      porId.set(l.id, {
        ...l, transferencia: null, valor: l.valor + (outra?.valor ?? 0),
        titular: l.transferencia?.recebida ? l.transferencia.de : perfil.nome,
        de_quem: outra ? `${outra.de_quem} e ${perfil.nome}` : perfil.nome,
        local: outra?.local ?? (perfil.id === aberto ? l.local : null),
      })
    }
  }
  const quando = (l: Lancamento) => (l.momento && !ehParcela(l) ? l.momento : l.data)
  return [...porId.values()].sort((a, b) => quando(b).localeCompare(quando(a)) || a.id - b.id)
}

/** Parcelas que ainda vão cair, a partir da última fatura de cada cartão (um pode estar um mês atrás do outro). */
export function aVencer(lancs: Lancamento[]) {
  const cartao = (l: Lancamento) => `${l.titular ?? (l.transferencia?.recebida ? l.transferencia.de : '')}|${l.cartao}`
  const ultimas = new Map<string, string>()
  for (const l of lancs) if (l.fatura > (ultimas.get(cartao(l)) ?? '')) ultimas.set(cartao(l), l.fatura)
  // cartão parado há tempo: o que já teria vencido não entra
  const seguinte = lancs.length ? somarMes([...ultimas.values()].sort().at(-1)!, 1) : ''
  const hoje = new Date().toISOString().slice(0, 7), desde = hoje < seguinte ? hoje : seguinte
  return lancs.filter(l => l.fatura === ultimas.get(cartao(l))).flatMap(l => {
    const m = l.titulo.match(/parcela (\d+)\/(\d+)/i)
    const meses = Array.from({ length: m ? Math.max(0, +m[2] - +m[1]) : 0 }, (_, i) => somarMes(l.fatura, i + 1)).filter(f => f >= desde)
    return meses.length ? [{ nome: loja(l.titulo), cartao: l.cartao, obs: l.obs, valor: l.valor, meses, total: l.valor * meses.length }] : []
  }).sort((a, b) => b.total - a.total)
}
