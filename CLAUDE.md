# Controle de gastos

Sistema local: `docker compose up -d` -> http://localhost:8765.

- `app.py`: API e servidor, só biblioteca padrão do Python, SQLite em `gastos.db`. Mudou: `docker compose restart`.
- `web/`: tela em React + Vite + shadcn/ui (Base UI). Mudou: `docker compose up -d --build`.
- Abas: Painel (uma fatura), Dashboards (período ou ano), Linha do tempo (mapa Leaflet + OpenStreetMap), Regras, Faturas (arquivos e Linha do Tempo).
- `demo/demo.py`: sistema com dados inventados; `demo/prints.mjs` gera os prints de `docs/` (GitHub Pages). Print público só com esses dados.
- `regras.json`: regras, editadas aqui ou na aba Regras. Reler o arquivo antes de editar, a tela também grava nele.

O sistema não chama IA nenhuma: quem cria as regras é o Claude, aqui no terminal, ou o usuário copia o pedido em Regras › Classificar com uma IA e cola a resposta (só nomes vão no pedido, sem valor, data ou local).

## Quando o usuário colar gastos sem regra

Usar a skill `identificar-gastos` (pesquisa o que é cada um e cria as regras). Resumo:

1. Adicionar as regras em `regras.json` (`contem`, `categoria`, `subtipo`, e `"assinatura": true` se for assinatura), reaproveitando categorias e subtipos existentes.
2. A comparação ignora acentos, maiúsculas e pontuação, e vale a regra de texto mais longo (a ordem não importa). Não repetir o mesmo `contem`.
3. Usar um trecho estável do nome, sem número de pedido nem "Parcela x/y".
4. O que não der para identificar com segurança fica na categoria "Sem regra". Perguntar ao usuário em vez de adivinhar.
5. Avisar para clicar em "Reanalisar". Não precisa reiniciar o servidor.

## Decisões

- O mês é o da fatura (vencimento, no nome do arquivo), não o da data da compra.
- Decisões do usuário sobre gastos específicos ficam em `CLAUDE.local.md` (não versionado: o repositório é público).
- Gasto que o usuário não lembra vai para Outros › Diversos (Outros é categoria de verdade, diferente de "Sem regra").
- Perfil nunca é excluído, só inativado.
- Importa OFX (preferido) e CSV. Os lançamentos são iguais, mas no OFX do Nubank o início do FITID é o horário da compra (não documentado), guardado em `lancamentos.momento`.
- PDF só da fatura do Mercado Pago (não achamos OFX/CSV para ela): o navegador extrai o texto (`web/src/lib/pdf.ts`) e `ler_pdf` interpreta, recusando se a soma não bater com os totais impressos. Não tem hora; em parcela, `momento` guarda só o dia da compra original, com o ano deduzido.
- Linha do Tempo do Maps (JSON do Android): o navegador extrai visitas e trajeto, e `local_em` cruza com `momento`. É dado sensível: não enviar a serviço externo (exceções: o mapa baixa do OpenStreetMap os quadros da região exibida, e "Baixar nomes" pede ao Overpass quadrados inteiros de 0,2 grau; o usuário recusou enviar os pontos, o nome é achado no banco local).
- Nome de local corrigido na tela fica em `nomes_editados` e vale para o mesmo `place_id` (ou até 50 m, se um dos dois não tem código).
- Fatura é por mês + cartão. O cartão vem do banco no OFX (`FID`/`ORG`); nome trocado na importação é lembrado pela conta (`ACCTID`).
- O arquivo original de cada fatura fica na tabela `arquivos`, para download.
- Transferência entre perfis (tabela `transferencias`) não mexe em `lancamentos`: guarda a identidade da compra e é aplicada em `listar_lancamentos`. No parcelamento vale para todas as parcelas, inclusive de faturas futuras.
- Observação da compra (tabela `observacoes`) usa a mesma identidade das transferências: vale para todas as parcelas, inclusive futuras, e acompanha a compra transferida.
- Dashboards têm três modos: um perfil, todos juntos e comparar. Juntos soma de volta as partes de uma compra dividida; mês só é comparado com outro quando todos os perfis têm fatura nele.
- `gastos.db`, `regras.json` e `CLAUDE.local.md` têm dados pessoais: não versionar. Exemplos em arquivo versionado devem ser genéricos.
