import urlWorker from 'pdfjs-dist/build/pdf.worker.min.mjs?url'

/** Texto do PDF, uma linha impressa por linha e colunas separadas por tab. Quem interpreta é o app.py (ler_pdf).
 *  Tudo no navegador: o arquivo só vai para o servidor local. */
export async function lerPdf(arquivo: File) {
  const { getDocument, GlobalWorkerOptions } = await import('pdfjs-dist')
  GlobalWorkerOptions.workerSrc = urlWorker
  const bytes = new Uint8Array(await arquivo.arrayBuffer())
  let binario = ''
  for (let i = 0; i < bytes.length; i += 8192) binario += String.fromCharCode(...bytes.subarray(i, i + 8192))
  const original = btoa(binario) // antes do getDocument, que toma os bytes para si
  const tarefa = getDocument({ data: bytes })
  try {
    const pdf = await tarefa.promise
    const saida: string[] = []
    for (let n = 1; n <= pdf.numPages; n++) {
      const linhas: { y: number; itens: { x: number; texto: string }[] }[] = []
      for (const item of (await (await pdf.getPage(n)).getTextContent()).items) {
        if (!('str' in item) || !item.str.trim()) continue
        const x = item.transform[4], y = item.transform[5]
        let linha = linhas.find(l => Math.abs(l.y - y) < 3)
        if (!linha) linhas.push(linha = { y, itens: [] })
        linha.itens.push({ x, texto: item.str.trim() })
      }
      for (const l of linhas.sort((a, b) => b.y - a.y)) saida.push(l.itens.sort((a, b) => a.x - b.x).map(i => i.texto).join('\t'))
    }
    return { texto: 'PDF\n' + saida.join('\n'), original }
  } catch (err) {
    throw new Error((err as Error).name === 'PasswordException' ? 'O PDF tem senha. Salve uma cópia sem senha e importe' : 'Não consegui abrir o PDF', { cause: err })
  } finally {
    await tarefa.destroy()
  }
}
