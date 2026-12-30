// Gera docs/prints a partir do demo.py aberto em URL. Precisa do pacote playwright.
import { chromium } from 'playwright'

const url = process.env.URL ?? 'http://localhost:8766', pasta = process.env.PASTA ?? 'docs/prints'
const navegador = await chromium.launch()
for (const [tema, sufixo] of [['light', 'claro'], ['dark', 'escuro']]) {
  const pagina = await navegador.newPage({ viewport: { width: 1280, height: 860 }, colorScheme: tema, locale: 'pt-BR', timezoneId: 'America/Sao_Paulo' })
  pagina.on('pageerror', e => { console.error('ERRO', e.message); process.exitCode = 1 })
  const foto = nome => pagina.screenshot({ path: `${pasta}/${nome}-${sufixo}.png` })
  const aba = async nome => { await pagina.getByRole('tab', { name: nome, exact: true }).click(); await pagina.waitForTimeout(600) }
  await pagina.goto(url)
  await pagina.getByText('Por categoria').waitFor()
  await pagina.waitForTimeout(600)
  await foto('painel')
  await aba('Dashboards')
  await foto('dashboards')
  await pagina.getByText('O que já está comprometido').scrollIntoViewIfNeeded()
  await pagina.evaluate(() => [...document.querySelectorAll('[data-slot=card-title]')].find(x => x.textContent === 'Parcelas a vencer' && x.closest('[data-slot=card]').textContent.includes('comprometido')).scrollIntoView({ block: 'start' }))
  await pagina.waitForTimeout(400)
  await foto('parcelas')
  await pagina.evaluate(() => scrollTo(0, 0))
  await pagina.getByRole('button', { name: 'Comparar perfis' }).click()
  await pagina.waitForTimeout(1000)
  await foto('comparar')
  await aba('Linha do tempo')
  await pagina.waitForLoadState('networkidle')
  await pagina.waitForTimeout(1500)
  await foto('mapa')
  await pagina.close()
}
await navegador.close()
