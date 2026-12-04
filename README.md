# BJJComm — versão beta standalone

Comunidade de Jiu-Jitsu (“Strava do Jiu-Jitsu”), em pt-BR, mobile-first, tema escuro com vermelho.
Versão independente, pronta para subir na Railway com Postgres. **Não está no ar** — é o código pronto para deploy.

## O que o app faz

- **Cadastro/login** com e-mail + senha (senha com hash) e **código de 6 dígitos** para confirmar o e-mail.
  - **Beta:** sem provedor de e-mail configurado, o código aparece na tela e na **caixa de entrada de teste dentro do app** (`GET /api/test-inbox?email=...`). Não inventamos entrega por e-mail.
  - Com `RESEND_API_KEY` configurada, o código é enviado de verdade pela Resend.
- **Perfil:** foto, nome, apelido, data de nascimento → **categoria IBJJF automática** (Juvenil, Adulto, Master 1–6), faixa com graus (juvenil < 18 anos: só branca, azul ou roxa), **academia em ordem alfabética com busca (lupinha)** e opção “Outra academia...”, **nome do mestre/professor obrigatório**.
- **For You:** post de treino com **foto**, número de rolas, minutos por rola (total calculado), duração e horário de início. Curtida chamada **“Oss”**. Só foto no For You.
- **Comunidade:** por academia — todo mundo da mesma academia se vê no mundo todo. Todo post aparece no For You (para quem segue) e na Comunidade (da academia).
- **Desafio mensal:** **36 rolas de 6 minutos por mês**, com barra de progresso. **Zera todo mês** — não conta rolas da vida toda.
- **Desafios semanais:** o atual é a **Semana da Raspagem** — subir vídeo da raspagem; os mais curtidos ganham destaque e troféu/selo. **Vídeo só nos desafios.**
- **Perfil do atleta:** clicar na foto/nome abre o perfil com dados públicos (nome, apelido, idade + categoria, faixa, academia, mestre), estatísticas (treinos, tempo de tatame, rolas do mês, selos) e só o feed dele. No próprio perfil, botão **“Editar meu perfil”**. A data de nascimento exata **não** aparece para outros atletas.
- **Denunciar:** botão em cada post de outro atleta, motivos: conteúdo impróprio/nudez, besteira/fora do tema, propaganda/divulgação, spam, outro. Não dá para denunciar o próprio post. **Sem propaganda de usuário** nos posts/vídeos.
- **Moderação:** aba visível **só para moderadores**. A **primeira conta confirmada (fundador, o Pedro) já vira moderadora**. Moderador adiciona outro moderador por e-mail (ex.: `Michelleoa@live.com`) — se a pessoa ainda não tem conta, fica pendente e vira moderadora ao confirmar o cadastro. A fila mostra post, nº de denúncias, motivos e quem denunciou; dá para **ocultar (restaurável)** ou **remover de vez**.
- **PWA:** `manifest.json` + ícone, para instalar na tela inicial (Android: “Instalar app”; iPhone: Compartilhar → “Adicionar à Tela de Início”).

## Academias

Gracie Barra, Alliance, CheckMat, GFTeam, Brazilian Top Team, Nova União, Atos, Carlson Gracie, AOJ, DreamArt, Fratres, De La Riva, Caio Terra Association e as de Sergipe: Natural Kombat, Team Ivan Lima, Sobral Jiu-Jitsu, LV Team - Sergipe, ARKA, Alan Martins Escola de Jiu-Jitsu, Braz Brothers Escola de Jiu-Jitsu, Kaju Jiu-Jitsu, Kactus Escola de Jiu-Jitsu, Marx Engel Team, Fit Combat Association, Team Salles BJJ, CT Luna BJJ, Escola de Jiu-Jitsu Hygor Peixoto, Centro de Lutas Bispo, C.T. Boneco Team, CT Igor Bezerra Jiu-Jitsu, LB Team Jiu-Jitsu, Centro de Treinamento Jeferson Vinícius, Escola de Jiu-Jitsu Prof. Eduardo Gordin, CFC - Camilo Fight Center, GMA / Two Brothers Jiu-Jitsu.

## Estrutura

```
bjjcomm-standalone/
  server.js          # API Express + Postgres + serve o frontend
  schema.sql         # Tabelas (o servidor executa na inicialização)
  public/
    index.html       # Telas: login, perfil, For You, Comunidade, Desafios, Moderação
    app.js           # Lógica do frontend
    style.css        # Tema escuro + vermelho
    manifest.json    # PWA
    icon.svg         # Ícone
  package.json  Procfile  .env.example
```

## Testar localmente

```bash
npm install
# Suba um Postgres local (ou use o da Railway) e exporte:
export DATABASE_URL=postgres://usuario:senha@localhost:5432/bjjcomm
export SESSION_SECRET=uma-string-longa-e-aleatoria
npm start
# Abra http://localhost:3000
```

O servidor cria as tabelas sozinho na primeira inicialização (`schema.sql`).

## Subir na Railway — passo a passo (Pedro, clica aqui)

1. **Domínio (já feito):** `bjjcomm.com.br` registrado no Registro.br.
2. **GitHub (já feito):** conta `geleiaoprodutor`. Crie um repositório novo chamado `bjjcomm` e suba esta pasta nele.
3. **Railway:** entre com o GitHub → **New project → GitHub Repository** → escolha o repositório `bjjcomm`.
4. **Banco:** dentro do projeto, clique em **Database → Postgres → Deploy**. Aguarde ficar **Online**.
5. **Variáveis:** no serviço do app, em **Variables**, confirme/adicione:
   - `DATABASE_URL` — a Railway preenche sozinha quando o Postgres está no mesmo projeto (referência `${{Postgres.DATABASE_URL}}`).
   - `SESSION_SECRET` — uma string longa e aleatória.
   - `RESEND_API_KEY` — só quando quiser e-mail de verdade (veja abaixo).
6. **Deploy:** a Railway faz o deploy sozinha a cada push no GitHub. O endereço provisório é algo como `bjjcomm.up.railway.app`.
7. **Domínio:** no serviço do app → **Settings → Domains** → adicione `bjjcomm.com.br` e copie os registros DNS para o Registro.br.
8. **Teste:** crie sua conta de novo no endereço novo (o beta começa do zero — conta, posts e estatísticas do protótipo não migram), preencha o perfil (Gracie Barra, professor Danilo Bananinha), poste um treino e teste a moderação com a Michele.

## E-mail de verdade (Resend)

1. Crie a conta na Resend (grátis: 3.000 e-mails/mês) e copie a `RESEND_API_KEY`.
2. Verifique o domínio `bjjcomm.com.br` na Resend (registros SPF/DKIM/DMARC no DNS do Registro.br).
3. Coloque `RESEND_API_KEY` e `RESEND_FROM=noreply@bjjcomm.com.br` nas variáveis da Railway e faça redeploy.
4. Sem a chave, o beta continua funcionando com o código na caixa de teste dentro do app — avise os testadores no WhatsApp.

## Limitações honestas (beta)

- O beta **começa do zero**: contas, posts e estatísticas do protótipo dentro do Muse **não migram** automaticamente.
- Fotos e vídeos são salvos como base64 no banco — funciona para o beta com poucos testadores; para crescer, o ideal é migrar para armazenamento de arquivos (ex.: S3/Railway Bucket).
- O primeiro acesso no plano barato pode ser lento; o app pode “dormir” sem uso.
- Lojas (App Store US$ 99/ano, Google Play US$ 25) são fase 2, depois do beta. No beta, use o PWA na tela inicial.
- Perfil de exemplo (só documentação, **não** é uma conta criada): Pedro Soares, “Geleia”, Master 2, 40 anos, Faixa Preta 1º grau, Gracie Barra, professor Danilo Bananinha.
