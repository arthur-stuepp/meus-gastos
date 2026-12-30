---
name: identificar-gastos
description: Pesquisa na internet o que são os gastos sem regra (categoria "Sem regra") e cria as regras em regras.json. Use quando o usuário colar a lista "Crie regras no regras.json para estes gastos sem regra", pedir para pesquisar/descobrir o que é um gasto ou estabelecimento da fatura, ou perguntar o que ficou sem regra.
---

# Identificar gastos

Os comandos rodam na raiz do projeto. O script só lê o `gastos.db`, nunca grava nele.

## 1. Ver o que falta e o contexto

```bash
python3 -B .claude/skills/identificar-gastos/regras.py pendentes
```

Mostra as categorias existentes e cada gasto sem regra com os gastos de dias próximos. Use os vizinhos para descobrir a cidade: a cidade habitual do usuário está em `CLAUDE.local.md`, mas ele viaja.

Fatura importada em OFX mostra a data real e a hora da compra; em CSV só a data do lançamento, que em loja física costuma ser o dia seguinte. A hora vale muito:
- compra a segundos ou minutos de outra é quase sempre no mesmo lugar;
- o horário ajuda a separar almoço, balada e loja;
- com a Linha do Tempo do Maps importada (aba Faturas), `estava em` traz a coordenada. Usar só para deduzir cidade e bairro: **nunca** pôr coordenada ou endereço em busca. O usuário abre o lugar exato em "Ver local" no painel. "INFERRED_HOME" indica compra online. Sem hora, sugerir reimportar o mês em OFX.

Se o usuário colou uma lista, trate só os itens dela. O que ele disser sobre um gasto vale mais que qualquer pesquisa.

## 2. Separar

- **Óbvio pelo nome** (Burger King, farmácia, supermercado): não pesquisar.
- **Estabelecimento desconhecido**: pesquisar.
- **Nome de pessoa**: não pesquisar, só se o usuário pedir. Perguntar o que foi. Primeiro nome solto nunca dá resultado.

## 3. Pesquisar (WebSearch, várias buscas na mesma rodada)

1. Limpar o nome: tirar o prefixo da maquininha (`Mp *`, `Zp*`, `B1p*`, `Hna*`, `Ipg*`, `Zig*`), `- NuPay`, `- Parcela x/y` e códigos. O nome vem cortado em uns 22 caracteres: completar ("Comercio de Ali" = "Comércio de Alimentos").
2. Primeira rodada em `standard`: `"nome" cidade`.
3. O que falhar, segunda rodada em `extended`: nome exato entre aspas e também `nome LTDA CNPJ`. O extrato muitas vezes traz a **razão social**, e a página de CNPJ dá o nome fantasia e a atividade.

Nas buscas vai só o nome do estabelecimento e a cidade. Nunca nome do usuário, valores ou datas.

## 4. Decidir

Só criar a regra se o nome bater **e** a cidade ou o contexto fizer sentido. Nome parecido não é prova: um nome que parece loja de capinha pode ser a razão social de um restaurante.
Na dúvida, deixar sem regra e dizer isso ao usuário.

## 5. Criar as regras

Reaproveitar categorias e subtipos existentes. `contem` é um trecho estável e específico, sem código nem parcela. Se o `contem` já existir, a regra é atualizada. Assinatura leva também `"assinatura": true` (tabela Assinaturas do Painel).

```bash
python3 -B .claude/skills/identificar-gastos/regras.py simular <<'J'
[{"contem": "burger king", "categoria": "Alimentação", "subtipo": "Lanches"}]
J
```

Conferir se só muda o esperado (atenção a gasto que já tinha categoria) e repetir com `gravar` no lugar de `simular`.

## 6. Responder

- Tabela curta: gasto, o que é, para onde foi. Dizer o que é certeza e o que é dedução.
- O que continua sem regra, com valores, perguntando primeiro os maiores.
- Links das fontes.
- Lembrar de clicar em **Reanalisar**.
