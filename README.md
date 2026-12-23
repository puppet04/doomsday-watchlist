# Maratona Vingadores: Secret Wars — Sala Colaborativa

> Watchlist colaborativa em tempo real para organizar e assistir aos filmes e séries pré-requisitos de **Vingadores: Secret Wars** (estreia em **17/12/2027**) em call com os amigos — **sem cadastro, sem login e 100% gratuita na nuvem**.

[![Acesse ao Vivo](https://img.shields.io/badge/Acessar_Ao_Vivo-GitHub_Pages-e11d48?style=for-the-badge&logo=github)](https://puppet04.github.io/doomsday-watchlist/)
![TypeScript](https://img.shields.io/badge/TypeScript-5.9-3178C6?style=flat-square&logo=typescript&logoColor=white)
![React 19](https://img.shields.io/badge/React-19-61DAFB?style=flat-square&logo=react&logoColor=black)
![Fastify 5](https://img.shields.io/badge/Fastify-5-000000?style=flat-square&logo=fastify&logoColor=white)
![WebSockets](https://img.shields.io/badge/Realtime-WebSockets-e11d48?style=flat-square)
![Turso & SQLite](https://img.shields.io/badge/Database-Turso_%2F_SQLite-38bdf8?style=flat-square)
![Tailwind CSS v4](https://img.shields.io/badge/Tailwind_CSS-v4-06B6D4?style=flat-square&logo=tailwindcss&logoColor=white)
![Playwright E2E](https://img.shields.io/badge/Playwright_E2E-73_tests-be123c?style=flat-square&logo=playwright&logoColor=white)

---

## Sobre o Projeto

Este projeto nasceu com uma ideia simples: transformar a maratona de preparação para **Vingadores: Secret Wars** com os amigos em call (Discord / WhatsApp / Meet) em uma experiência **interativa, sincronizada, leve e sem burocracia**.

Em vez de listas estáticas ou planilhas compartilhadas, a aplicação entrega salas colaborativas ao vivo em tema **vermelho carmesim** com votação secreta, contagem regressiva sincronizada para dar `PLAY!` junto, transmissão de tela P2P Full HD, painel exclusivo para o Host da call e persistência em nuvem que nunca perde o histórico do grupo.

---

## Como Usar (Guia Rápido)

Você não precisa criar conta nem instalar nada para assistir com seus amigos:

1. **Abra o site:** acesse **[puppet04.github.io/doomsday-watchlist](https://puppet04.github.io/doomsday-watchlist/)**.
2. **Crie uma sala:** na aba **Criar Sala**, escolha seu apelido e defina um **PIN do Host** (4 a 6 dígitos) para controlar a votação, os filmes extras e o modo apresentação.
3. **Chame a galera:** só o Host vê o botão **Copiar Convite** no topo da tela e compartilha o link privado (`?sala=CODIGO&convite=CHAVE`) na call (com opção de revogar e gerar **Novo Convite** no Painel do Host).
4. **Assistam juntos:** votem no próximo filme, cliquem em **"🍿 Tô pronto!"**, sincronizem a contagem **`3, 2, 1, PLAY!`** e avaliem ao final.

> **Nota sobre o plano gratuito do servidor:** como o backend roda gratuitamente no Render, após ~15 minutos sem uso o container hiberna. O **primeiro carregamento** após um tempo parado pode levar cerca de **30 a 50 segundos** para acordar; depois disso, tudo roda em tempo real e **nenhum dado é perdido** (tudo fica salvo em nuvem no banco Turso).

---

## Principais Funcionalidades

### Catálogo, Pôsteres & Progresso
- **14 títulos curados** (`39h 10min` no total, incluindo filmes, *Vingadores: Doomsday* e as duas temporadas completas de *Loki*) divididos nos **4 universos da saga**: `Terra-616`, `Terra-10005`, `Terra-828` e `Multiverso / AVT`.
- **Pôsteres oficiais via TMDB CDN** (`decoding="async"`, dimensões intrínsecas para evitar layout shift) com fallback automático para **pôsteres exclusivos em SVG inline**.
- **Controle pessoal vs. grupo:** cada filme mostra **todos que marcaram como visto**, painel compacto **Horas da Galera** (total de horas e progresso individual filtrável por amigo) e ausência de prazo fixo para maratonar no ritmo do grupo.

### Votação ao Vivo & Watch Party para Call
- **Votação atômica em tempo real:** voto único alternável (votar, trocar ou retirar voto) apenas em filmes ainda pendentes.
- **`🎭 Voto Secreto` (Blind Voting):** enquanto a votação está aberta, o servidor oculta completamente a contagem parcial e quem votou em quê — só revelando quando o Host encerrar.
- **Roleta de desempate sincronizada:** sorteio animado ou escolha manual do Host com celebração em confete.
- **Watch Party sincronizada:** lista de presença ao vivo com coroa do Host (`♛`), check de prontidão (**"🍿 Tô pronto!"**), contagem regressiva **`3, 2, 1, PLAY!`** compensada pelo relógio do servidor com aviso sonoro (Web Audio API com `AudioContext` reutilizado), timer compartilhado e botão **"Pedir Pausa ⏸"**.
- **Transmissão de Tela ao Vivo (WebRTC P2P):** o Host pode compartilhar a aba ou janela do filme direto no player do site em **Full HD (`1080p30`/`1080p60`)**, áudio estéreo Opus, tela cheia com reações flutuantes para Host e espectadores (até **6 espectadores simultâneos** em modo P2P gratuito) e guia rápido anti-tela preta para streamings com DRM.
- **Reações flutuantes ao vivo:** 7 emojis (`🔥 🤯 😂 😭 👏 🍿 💚`) com disparo local instantâneo, broadcast WebSocket sem espera de banco, limite anti-spam (`5 / 3s`) e botão para silenciar.

### Apresentação, Reviews & Backup
- **Modo Slides & Host Spotlight:** navegue pelo teclado (`←`, `→`, `ESC`) com opção para o Host apresentar o slide ativo para toda a sala (**"Seguir o Host"** / **"Navegar Livre"**).
- **Avaliações com proteção de spoiler:** notas de 1 a 5 estrelas, comentários de até 200 caracteres com blur opcional de spoiler, **Pódio da Maratona** (Top filmes e médias por universo) e **Feed da Sala** (últimos 50 eventos em tempo real).
- **Busca Inteligente & Filmes Extras para todos:** **qualquer participante** pode clicar em **Adicionar Filme** no topo ou nos filtros e buscar por nome ou **colar links do Letterboxd, IMDb ou TMDB** (puxando capa, ano e duração automaticamente via **IMDb + TVMaze + Wikidata pt-BR** e **TMDB** quando configurada), com sugestões rápidas em 1 clique. O Host mantém o controle de remoção, trava opcional (`lockProgress`) e **Exportar / Importar Backup JSON** sanitizado.

### Performance & Fluidez
- **Code-splitting sob demanda:** `LiveStreamPanel`, `SlidesView`, `PodiumModal`, `ReviewModal`, `ActivityFeedDrawer`, `CustomMovieModal`, `HostAuthModal` e `canvas-confetti` são carregados apenas quando abertos/usados.
- **Renderização enxuta:** contextos isolados para `Toasts` e `Reações` flutuantes, `RoomContext` memoizado, `CountdownClock` isolado, `React.memo` nos cards/pôsteres/painéis, `content-visibility: auto` na grade de filmes e reconexão instantânea do WebSocket ao voltar para a aba (`visibilitychange` / `online`).
- **Cache HTTP otimizado:** `Cache-Control: immutable` de 1 ano para assets versionados (`/assets/*`), `no-cache` no `index.html` e `no-store, private` em todas as APIs.

---

## Arquitetura & Fluxo

```mermaid
flowchart LR
    U["Navegador dos Amigos (Sem Login)"] -->|HTTPS + WSS| FE["Frontend React 19 + Vite (GitHub Pages)"]
    FE -->|REST API + WebSockets| BE["Backend Node 22 + Fastify 5 (Docker no Render)"]
    BE -->|"SQL Persistente (@libsql/client)"| DB["Banco Turso / libSQL (Zero-Reset na Nuvem)"]
    BE -->|SQLite WAL Local| LDB["SQLite Local (Dev / Túnel)"]
    BE -.->|"Busca Opcional"| TMDBAPI["TMDB REST API"]
    U -.->|"Pôsteres w500 (ou Fallback SVG)"| TMDBCDN["TMDB Image CDN"]
```

### Estrutura do Monorepo

```text
doomsday-watchlist/
├── packages/shared/       # Catálogo oficial, matemática de progresso, schemas Zod e contratos REST/WS
├── apps/server/           # API REST Fastify 5, hub WebSocket, autenticação scrypt/HMAC e DB Turso/SQLite
├── apps/web/              # Interface React 19 + TypeScript + Vite 8 + Tailwind CSS v4 + fallback Solo
├── tests/e2e/             # Suíte Playwright E2E multi-browser (Tier 1 e Tier 2)
├── scripts/tunnel.mjs     # Túnel opcional para hospedagem pontual via Cloudflare
├── .github/workflows/     # Build e publicação automática do frontend no GitHub Pages (pages.yml)
├── Dockerfile             # Empacotamento multi-stage pronto para produção
└── render.yaml            # Configuração de deploy no Render
```

---

## Tecnologias, APIs & Ferramentas Utilizadas

| Camada | Tecnologias e APIs | Papel no Projeto |
| :--- | :--- | :--- |
| **Frontend** | React 19, TypeScript 5.9, Vite 8, Tailwind CSS v4, Lucide React, Canvas Confetti, Web Audio API | Interface responsiva (até 320px), tema carmesim Secret Wars, code-splitting, modo Grade/Slides e modo Solo (`localStorage`). |
| **Backend & Realtime** | Node.js 22, Fastify 5, `@fastify/websocket` (`ws`), `@fastify/cors`, `@fastify/static`, Zod | API REST tipada, broadcast em tempo real por sala, rate limiting e proteção de rotas do Host. |
| **Banco de Dados** | Turso (`@libsql/client`), SQLite WAL (`better-sqlite3`) | Persistência gratuita em nuvem no Render (sem resetar dados) e banco local rápido para desenvolvimento. |
| **Mídia & APIs Externas** | TMDB Image CDN (`image.tmdb.org`), API REST do TMDB (busca opcional de títulos extras) | Pôsteres oficiais em alta resolução com fallback SVG automático e busca opcional de filmes extras. |
| **Infraestrutura & Deploy** | GitHub Pages, GitHub Actions, Render (Docker Blueprint), Cloudflare Tunnel (`cloudflared`) | Hospedagem 100% gratuita para frontend + backend + banco em nuvem, sem custos fixos. |
| **Qualidade & Testes** | Vitest, Testing Library (`jsdom`), Playwright | **Testes unitários/integração** + **73 testes E2E** cobrindo auth, WebSockets, XSS, CSRF, mobile e fallback offline. |
| **Workflow & Ferramentas** | Google Antigravity, Google Gemini, Git | Apoio na prototipagem inicial, aceleração do desenvolvimento, revisão técnica e validação de cenários de teste. |

---

## Segurança & Confiabilidade

- **Links privados com chave de 128 bits & rotação:** cada sala possui uma `invite_key` criptográfica exigida no link (`?sala=CODIGO&convite=CHAVE`) para entrar como convidado — alterando apenas `?sala=...` no navegador ou F12 o servidor bloqueia com `403 INVALID_INVITE`. Só o Host vê **Copiar Convite** e pode invalidar o link antigo a qualquer momento com **Novo Convite**.
- **Sem listagem pública nem descoberta de salas (anti-enumeração):** não existe endpoint de catálogo global (`GET /api/rooms` removido), consultas `/exists` sem chave válida respondem `exists: false` e o painel exibe apenas salas recentes armazenadas localmente no navegador do próprio usuário.
- **Cookies `HttpOnly`, CSRF Origin & Sessões `HMAC-SHA256` (TTL 30 dias):** sessões autenticam por token `HMAC-SHA256` com expiração de 30 dias e cookie assinado `HttpOnly` (`doomsday_sess`) em tempo constante (`timingSafeEqual`), exigindo `Origin` confiável em mutações autenticadas apenas por cookie (anti-CSRF), bloqueio de origens não autorizadas no handshake WebSocket (`403`) e compatibilidade para o Host recuperar acesso via Código + PIN.
- **PIN do Host seguro & rate limiting:** PIN armazenado com hash criptográfico `scrypt` e bloqueio automático (`429 RATE_LIMITED`) contra força bruta em PINs, chaves de convite, sondagem de salas, criação em massa e rajadas de mutações.
- **Blind Voting, headers HTTP & CSP completo:** votos isolados no servidor até a revelação oficial, validação rigorosa com **Zod v4** em todas as rotas, headers de segurança e **Content-Security-Policy** (`script-src 'self'`, `object-src 'none'`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `HSTS` e `Cache-Control: no-store` nas APIs) no frontend e no backend, além de exportação JSON sanitizada sem vazamento de segredos.

---

## Créditos & Aviso Legal

- Os pôsteres oficiais dos filmes e séries são fornecidos via CDN do **TMDB (The Movie Database)**. Este projeto utiliza dados e imagens do TMDB, mas não é endossado ou certificado pelo TMDB.
- Projeto sem fins lucrativos feito para estudo, portfólio e sessões entre amigos.
