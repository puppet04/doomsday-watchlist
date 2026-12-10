# Maratona Vingadores: Doomsday — Sala Colaborativa

Watchlist interativa em tempo real para assistir aos filmes e séries pré-requisitos de **Vingadores: Doomsday** em call com os amigos — sem login nem burocracia.

## Funcionalidades

- **Catálogo curado (13 títulos)** com **pôsteres reais oficiais via TMDB** (com fallback automático para **13 pôsteres exclusivos em SVG** caso falhe a rede) e os **4 universos** (`Terra-616`, `Terra-10005`, `Terra-828`, `Multiverso / AVT`).
- **Guia Loki Completo (12 eps / 36h 40min) vs Enxuto (5 eps-chave / 31h 00min)** com checklist de episódios integrado proporcionalmente ao progresso.
- **Sala em tempo real sem login:** entre por link (`?sala=DOOM-616`) + apelido; **PIN do Host** protegido com hash `scrypt` no servidor e sessão assinada por HMAC que sobrevive ao `F5`.
- **Votação ao vivo & `🎭 Voto Secreto`:** votos escondidos no servidor até o Host revelar, **desempate animado sincronizado** e confete.
- **Watch Party para call:** presença ao vivo com coroa do Host (`♛`), **"🍿 Tô pronto!"** (Ready Check), contagem **`3, 2, 1, PLAY!`** compensada pelo relógio do servidor (+ som), relógio compartilhado, **"Pedir Pausa ⏸"** e reações flutuantes (`🔥 🤯 😂 😭 👏 🍿 💚`).
- **Modo Slides sincronizado ("Seguir o Host")**, **Avaliações com proteção de spoiler**, **Pódio da Maratona**, **Feed da Sala**, filmes extras do Host e **Exportar/Importar Backup JSON**.
- **Modo Solo / Demo:** funciona offline no navegador usando `localStorage` caso nenhum servidor esteja conectado.

---

## Arquitetura (Monorepo)

- `packages/shared` (`@doomsday/shared`): catálogo oficial, matemática de progresso/ritmo, schemas Zod e contratos REST/WebSocket.
- `apps/server` (`@doomsday/server`): backend Node 22 + Fastify 5 + WebSocket + adaptador unificado **SQLite WAL** (local) e **Turso / libSQL** (nuvem gratuita zero-reset).
- `apps/web` (`@doomsday/web`): front-end React 19 + TypeScript + Vite + Tailwind CSS v4 (tema Doctor Doom).
- `tests/e2e`: suíte Playwright E2E cobrindo API, WebSockets e múltiplos navegadores.

---

## Rodando localmente

```bash
npm install
npm run dev
```

- Front-end (Vite): `http://localhost:5173`
- Back-end (API + WS): `http://localhost:3000`

Ou em produção (servidor único com SQLite persistente em `./data/doomsday.sqlite`):

```bash
npm run build
npm start
```

### Subir no seu PC na hora da call (link público grátis com Cloudflare Tunnel)

```bash
npm run build
npm run tunnel
```

Se o `cloudflared` estiver instalado, ele abre automaticamente um link `https://...trycloudflare.com` pronto para mandar na call!

---

## Deploy 100% Gratuito na Nuvem (Sem Resetar Dados!)

O Front-end fica hospedado grátis no **GitHub Pages** (`.github/workflows/pages.yml`), e o Back-end roda grátis no **Render** (`render.yaml` + `Dockerfile`) conectado a um banco **Turso** 100% gratuito que **nunca apaga seus dados** mesmo quando o servidor do Render dorme.

### Passo 1 — Criar banco gratuito no Turso (1 min)
1. Acesse [turso.tech](https://turso.tech) e entre com **Continue with GitHub** (plano Starter é 100% grátis).
2. Crie um banco chamado `doomsday-watchlist`.
3. Copie:
   - **`TURSO_DATABASE_URL`** (`libsql://...`)
   - **`TURSO_AUTH_TOKEN`** (token gerado no painel do banco)

### Passo 2 — Subir o Back-end grátis no Render via Blueprint (1 min)
1. Acesse [render.com](https://render.com) e entre com **GitHub**.
2. Clique em **New → Blueprint** e selecione o repositório `puppet04/doomsday-watchlist`.
3. O arquivo `render.yaml` configura tudo automaticamente — só cole:
   - `TURSO_DATABASE_URL`
   - `TURSO_AUTH_TOKEN`
   - *(Opcional)* `TMDB_API_KEY` se quiser buscar pôsteres de filmes extras direto pelo TMDB.
4. Após concluir o deploy, copie a URL do serviço (ex: `https://doomsday-watchlist-api.onrender.com`).

### Passo 3 — Conectar o GitHub Pages ao seu Back-end
1. No repositório no GitHub, vá em **Settings → Pages** e garanta que **Source** esteja em **GitHub Actions**.
2. Vá em **Settings → Secrets and variables → Actions → Variables** e crie a variável:
   - Nome: `VITE_API_URL`
   - Valor: a URL do seu servidor no Render (sem barra no final, ex: `https://doomsday-watchlist-api.onrender.com`)
3. Rode o workflow **Deploy Frontend to GitHub Pages** (ou faça um novo push) e pronto — acesse `https://puppet04.github.io/doomsday-watchlist/`.
   *(Também é possível testar na hora passando `?api=https://seu-servidor.onrender.com` na URL ou colando em "Configurar URL do Servidor" no Lobby.)*

---

## Créditos

- Os pôsteres oficiais dos filmes e séries são carregados via CDN do **TMDB (The Movie Database)**. Este projeto utiliza dados/imagens do TMDB, mas não é endossado ou certificado pelo TMDB.
