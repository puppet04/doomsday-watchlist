# Maratona Vingadores: Doomsday — Sala Colaborativa

> Watchlist colaborativa em tempo real para organizar e assistir aos filmes e séries pré-requisitos de **Vingadores: Doomsday** em call com os amigos — **sem cadastro, sem login e 100% gratuita na nuvem**.

[![Acesse ao Vivo](https://img.shields.io/badge/Acessar_Ao_Vivo-GitHub_Pages-10b981?style=for-the-badge&logo=github)](https://puppet04.github.io/doomsday-watchlist/)
![TypeScript](https://img.shields.io/badge/TypeScript-5.9-3178C6?style=flat-square&logo=typescript&logoColor=white)
![React 19](https://img.shields.io/badge/React-19-61DAFB?style=flat-square&logo=react&logoColor=black)
![Fastify 5](https://img.shields.io/badge/Fastify-5-000000?style=flat-square&logo=fastify&logoColor=white)
![WebSockets](https://img.shields.io/badge/Realtime-WebSockets-22c55e?style=flat-square)
![Turso & SQLite](https://img.shields.io/badge/Database-Turso_%2F_SQLite-4FF8D2?style=flat-square)
![Tailwind CSS v4](https://img.shields.io/badge/Tailwind_CSS-v4-06B6D4?style=flat-square&logo=tailwindcss&logoColor=white)
![Playwright E2E](https://img.shields.io/badge/Playwright_E2E-73_tests-2EAD33?style=flat-square&logo=playwright&logoColor=white)

---

## Sobre o Projeto

Este projeto nasceu com uma ideia simples: transformar a maratona de preparação para **Vingadores: Doomsday** com os amigos em call (Discord / WhatsApp / Meet) em uma experiência **interativa, sincronizada e sem burocracia**.

Em vez de listas estáticas ou planilhas compartilhadas, a aplicação entrega salas colaborativas ao vivo com votação secreta, contagem regressiva sincronizada para dar `PLAY!` junto, painel exclusivo para o Host da call, acompanhamento proporcional dos episódios de *Loki* e persistência em nuvem que nunca perde o histórico do grupo.

---

## Como Usar (Guia Rápido)

Você não precisa criar conta nem instalar nada para assistir com seus amigos:

1. **Abra o site:** acesse **[puppet04.github.io/doomsday-watchlist](https://puppet04.github.io/doomsday-watchlist/)**.
2. **Crie uma sala:** na aba **Criar Sala**, escolha seu apelido e defina um **PIN do Host** (4 a 6 dígitos) para controlar a votação, os filmes extras e o modo apresentação.
3. **Chame a galera:** clique em **Copiar Convite** no topo da tela e envie o link (`?sala=CODIGO`) na call. Seus amigos entram direto só colocando o apelido.
4. **Assistam juntos:** votem no próximo filme, cliquem em **"🍿 Tô pronto!"**, sincronizem a contagem **`3, 2, 1, PLAY!`** e avaliem ao final — ou use o **Modo Solo / Demo** para navegar offline salvando no próprio navegador (`localStorage`).

> **Nota sobre o plano gratuito do servidor:** como o backend roda gratuitamente no Render, após ~15 minutos sem uso o container hiberna. O **primeiro carregamento** após um tempo parado pode levar cerca de **30 a 50 segundos** para acordar; depois disso, tudo roda em tempo real e **nenhum dado é perdido** (tudo fica salvo em nuvem no banco Turso).

---

## Principais Funcionalidades

### Catálogo, Pôsteres & Progresso
- **13 títulos curados** divididos nos **4 universos da saga**: `Terra-616`, `Terra-10005`, `Terra-828` e `Multiverso / AVT`.
- **Pôsteres oficiais via TMDB CDN** com fallback automático para **13 pôsteres exclusivos em SVG inline** caso a rede ou CDN esteja bloqueada.
- **Guia Loki (T1 & T2) proporcional:** alterne entre o modo **Completo (`12 eps` — total `36h 40min`)** e o modo **Enxuto (`5 eps-chave` — total `31h 00min`)**, recalculando automaticamente a barra de progresso e o ritmo sugerido até a estreia em Brasília.
- **Controle pessoal vs. grupo:** marcação coletiva (`Assistido`) independente da tag pessoal **`Já vi antes`**, filtros por universo/status, busca por título e ordenação por nota ou duração.

### Votação ao Vivo & Watch Party para Call
- **Votação atômica em tempo real:** voto único alternável (votar, trocar ou retirar voto) apenas em filmes ainda pendentes.
- **`🎭 Voto Secreto` (Blind Voting):** enquanto a votação está aberta, o servidor oculta completamente a contagem parcial e quem votou em quê — só revelando quando o Host encerrar.
- **Roleta de desempate sincronizada:** sorteio animado ou escolha manual do Host com celebração em confete.
- **Watch Party sincronizada:** lista de presença ao vivo com coroa do Host (`♛`), check de prontidão (**"🍿 Tô pronto!"**), contagem regressiva **`3, 2, 1, PLAY!`** compensada pelo relógio do servidor com aviso sonoro (Web Audio API), timer compartilhado e botão **"Pedir Pausa ⏸"**.
- **Reações flutuantes ao vivo:** 7 emojis (`🔥 🤯 😂 😭 👏 🍿 💚`) com limite anti-spam (`5 / 3s`) e botão para silenciar.

### Apresentação, Reviews & Backup
- **Modo Slides & Host Spotlight:** navegue pelo teclado (`←`, `→`, `ESC`) com opção para o Host apresentar o slide ativo para toda a sala (**"Seguir o Host"** / **"Navegar Livre"**).
- **Avaliações com proteção de spoiler:** notas de 1 a 5 estrelas, comentários de até 200 caracteres com blur opcional de spoiler, **Pódio da Maratona** (Top filmes e médias por universo) e **Feed da Sala** (últimos 50 eventos em tempo real).
- **Filmes extras & Backup JSON:** o Host pode adicionar títulos personalizados (URL manual ou busca no TMDB quando configurada), bloquear edições de convidados (`lockProgress`) e **Exportar / Importar Backup JSON** sanitizado.

---

## Arquitetura & Fluxo

```mermaid
flowchart LR
    U["Navegador dos Amigos (Sem Login)"] -->|HTTPS + WSS| FE["Frontend React 19 + Vite (GitHub Pages)"]
    FE -->|REST API + WebSockets| BE["Backend Node 22 + Fastify 5 (Docker no Render)"]
    BE -->|"SQL Persistente (@libsql/client)"| DB["Banco Turso / libSQL (Zero-Reset na Nuvem)"]
    BE -->|SQLite WAL Local| LDB["SQLite Local (Dev / Túnel)"]
    BE -.->|"Busca Opcional (TMDB_API_KEY)"| TMDBAPI["TMDB REST API"]
    U -.->|"Pôsteres w500 (ou Fallback SVG)"| TMDBCDN["TMDB Image CDN"]
```

### Estrutura do Monorepo

```text
doomsday-watchlist/
├── packages/shared/       # Catálogo oficial, matemática de progresso, schemas Zod e contratos REST/WS
├── apps/server/           # API REST Fastify 5, hub WebSocket, autenticação scrypt/HMAC e DB Turso/SQLite
├── apps/web/              # Interface React 19 + TypeScript + Vite 8 + Tailwind CSS v4 + fallback Solo
├── tests/e2e/             # Suíte Playwright E2E multi-browser (Tier 1 e Tier 2)
├── scripts/tunnel.mjs     # Túnel rápido opcional via Cloudflare para rodar direto do PC na call
├── .github/workflows/     # Build e deploy automático do frontend para o GitHub Pages (pages.yml)
├── Dockerfile             # Empacotamento multi-stage pronto para produção
└── render.yaml            # Blueprint 1-clique para deploy gratuito no Render
```

---

## Tecnologias, APIs & Ferramentas Utilizadas

| Camada | Tecnologias e APIs | Papel no Projeto |
| :--- | :--- | :--- |
| **Frontend** | React 19, TypeScript 5.9, Vite 8, Tailwind CSS v4, Lucide React, Canvas Confetti, Web Audio API | Interface responsiva (até 320px), modo Grade/Slides, áudio na contagem e modo Solo (`localStorage`). |
| **Backend & Realtime** | Node.js 22, Fastify 5, `@fastify/websocket` (`ws`), `@fastify/cors`, `@fastify/static`, Zod | API REST tipada, broadcast em tempo real por sala, rate limiting e proteção de rotas do Host. |
| **Banco de Dados** | Turso (`@libsql/client`), SQLite WAL (`better-sqlite3`) | Persistência gratuita em nuvem no Render (sem resetar dados) e banco local rápido para desenvolvimento. |
| **Mídia & APIs Externas** | TMDB Image CDN (`image.tmdb.org`), API REST do TMDB (opcional via `TMDB_API_KEY`) | Pôsteres oficiais em alta resolução com fallback SVG automático e busca opcional de filmes extras. |
| **Infraestrutura & Deploy** | GitHub Pages, GitHub Actions, Render (Docker Blueprint), Cloudflare Tunnel (`cloudflared`) | Hospedagem 100% gratuita para frontend + backend + banco em nuvem, sem custos fixos. |
| **Qualidade & Testes** | Vitest, Testing Library (`jsdom`), Playwright | **39 testes unitários/integração** + **73 testes E2E** cobrindo auth, WebSockets, XSS e fallback offline. |

### Desenvolvimento Assistido por IA

- **[Google Antigravity](https://antigravity.google/):** utilizado no desenvolvimento colaborativo assistido por agentes para arquitetura do monorepo, implementação completa do backend (Fastify, WebSockets, persistência Turso/SQLite), construção do frontend React, criação da suíte de testes automatizados (Vitest + Playwright), auditoria de segurança e configuração do pipeline gratuito de deploy (GitHub Actions + Render + Turso).
- **Google Gemini:** utilizado na concepção inicial e prototipagem visual da primeira versão da interface.

---

## Segurança & Confiabilidade

- **PIN do Host seguro:** armazenado com hash criptográfico `scrypt` + comparação `timingSafeEqual` e bloqueio contra força bruta (`429 RATE_LIMITED` após 5 tentativas/minuto).
- **Sessões assinadas por sala:** tokens `HMAC-SHA256` validados em comparação canônica em tempo constante tanto no REST quanto no primeiro frame WebSocket (sobrevive a recarregamentos `F5`).
- **Blind Voting real:** os votos ficam isolados no backend e a API omite `tallies` e escolhas individuais até a transição oficial de revelação.
- **Neutralização de XSS e sanitização:** validação rigorosa via **Zod** em todas as entradas, bloqueio de URLs `javascript:` e sanitização recursiva no export JSON (zero vazamento de tokens ou hashes).

---

## Rodando Localmente & Testes

Pré-requisito: **Node.js `>= 22.12.0`**.

```bash
# 1. Clonar e instalar dependências
git clone https://github.com/puppet04/doomsday-watchlist.git
cd doomsday-watchlist
npm install

# 2. Subir em modo desenvolvimento (Front Vite :5173 + Back API/WS :3000)
npm run dev
```

Para rodar em modo produção local (servidor único com SQLite persistente em `./data/doomsday.sqlite`):

```bash
npm run build
npm start
```

Para abrir um link público temporário direto do seu PC na noite da call (requer `cloudflared`):

```bash
npm run build
npm run tunnel
```

### Verificação e Suítes Automatizadas

```bash
# Checagem de tipos TypeScript + testes unitários/integração (39 testes)
npm run typecheck
npm test

# Suíte Playwright E2E completa (73 testes: Tier 1 = 36, Tier 2 = 37)
npm --prefix tests/e2e install
npx --prefix tests/e2e playwright install chromium
npm --prefix tests/e2e run test:tier1
npm --prefix tests/e2e run test:tier2
```

---

<details>
<summary><strong>Deploy 100% Gratuito na Nuvem (Turso + Render + GitHub Pages)</strong></summary>

1. **Banco gratuito no Turso:** crie uma conta em [turso.tech](https://turso.tech), gere o banco `doomsday-watchlist` e copie `TURSO_DATABASE_URL` (`libsql://...`) e `TURSO_AUTH_TOKEN`.
2. **Backend grátis no Render (`render.yaml`):** em [render.com](https://render.com), acesse **New → Blueprint**, conecte o repositório e preencha `TURSO_DATABASE_URL` e `TURSO_AUTH_TOKEN` (e, se desejar, `TMDB_API_KEY`).
3. **Frontend grátis no GitHub Pages (`.github/workflows/pages.yml`):** em **Settings → Pages**, selecione **GitHub Actions**; em **Settings → Secrets and variables → Actions → Variables**, crie `VITE_API_URL` com a URL do seu serviço no Render (`https://...onrender.com`) e execute o workflow.

</details>

---

## Créditos & Aviso Legal

- Os pôsteres oficiais dos filmes e séries são fornecidos via CDN do **TMDB (The Movie Database)**. Este projeto utiliza dados e imagens do TMDB, mas não é endossado ou certificado pelo TMDB.
- Projeto sem fins lucrativos feito para estudo, portfólio e sessões entre amigos.
