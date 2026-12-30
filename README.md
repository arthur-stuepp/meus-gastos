# Meus gastos

Controle de gastos do cartão de crédito que roda só no seu computador. Você importa a fatura e ele separa cada compra em categorias, mostra as parcelas que ainda vão vencer e compara os meses.

**[Ver as telas](https://arthur-stuepp.github.io/meus-gastos/)**

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/prints/painel-escuro.png">
  <img src="docs/prints/painel-claro.png" alt="Painel de uma fatura, com dados inventados">
</picture>

## O que faz

- **Importa faturas** em OFX (preferido) ou CSV do Nubank, e em PDF do cartão Mercado Pago.
- **Classifica as compras** por regras de texto que você cria na tela. O que não tem regra fica separado para você resolver.
- **Painel** de cada fatura: total por cartão, categorias, parcelamentos, assinaturas e evolução.
- **Dashboards** por período ou ano, incluindo as parcelas a vencer.
- **Perfis** para mais de uma pessoa: dá para passar uma compra inteira, ou uma parte dela, de um perfil para outro e comparar os gastos.
- **Observações** nas compras, que valem para todas as parcelas.
- **Linha do tempo** (opcional): cruza a hora da compra com a Linha do Tempo do Google Maps, exportada do Android, e mostra no mapa onde você estava.
- **Tema** claro, escuro ou igual ao do sistema.

## Como rodar

Precisa do Docker com o Compose.

```bash
git clone https://github.com/arthur-stuepp/meus-gastos.git
cd meus-gastos
cp regras.exemplo.json regras.json
docker compose up -d
```

Abra <http://localhost:8765>, crie um perfil e importe uma fatura. O banco `gastos.db` é criado sozinho.

O container roda com o usuário `1000:1000`. Se o seu for outro (`id -u`), ajuste em `docker-compose.yml`.

## Privacidade

Os dados ficam em arquivos na pasta do projeto, que o Git ignora:

| Arquivo | O que guarda |
|---|---|
| `gastos.db` | compras, faturas originais, observações e localização |
| `regras.json` | suas regras, que revelam onde você compra |

- O sistema não tem login. A porta só é aberta para a própria máquina (`127.0.0.1`): não exponha na rede.
- O sistema não envia nenhuma compra para fora. Só o mapa usa a internet: baixa as imagens da região exibida do OpenStreetMap e, se você clicar em "Baixar nomes", consulta os lugares de uma região inteira no Overpass, sem enviar os pontos onde você esteve.
- **Backup:** pare o sistema com `docker compose stop` e copie `gastos.db` e `regras.json`.

## Regras

Cada regra procura um texto no nome da compra, sem diferenciar acentos, maiúsculas ou pontuação. Se mais de uma servir, vale a de texto mais longo.

```json
{"contem": "google one", "categoria": "Compras / Assinaturas", "subtipo": "Google One", "assinatura": true}
```

Na aba Regras, **Classificar com uma IA** monta um pedido com os gastos sem regra e as suas regras para você colar na IA que preferir. Cole a resposta de volta, confira o que muda e substitua as regras. O pedido leva só nomes de gastos e regras, sem valores, datas nem locais.

Edite na aba Regras ou direto em `regras.json` e clique em **Reanalisar** para aplicar ao que já foi importado.

## Desenvolvimento

- `app.py`: API e servidor, só com a biblioteca padrão do Python, e SQLite. Depois de mudar: `docker compose restart`.
- `web/`: tela em React, Vite e shadcn/ui. Depois de mudar: `docker compose up -d --build`.
- `CLAUDE.md` e `.claude/`: instruções para usar o Claude Code no projeto, como a skill que pesquisa gastos desconhecidos e cria as regras.

### Demonstração

`demo/demo.py` abre o sistema com dados inventados, sem tocar no seu banco. Os prints em `docs/` saem dele:

```bash
docker compose run --rm -p 127.0.0.1:8766:8765 app python demo/demo.py   # http://localhost:8766
node demo/prints.mjs                                                     # precisa do pacote playwright
```
