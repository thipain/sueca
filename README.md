# Sueca: jogo de cartas com desafios

Jogo para navegador, pensado para celular. Uma pessoa cria a sala, manda o link no grupo e todos veem as cartas tiradas em tempo real.

**Jogue em:** https://sueca-da-galera-271.web.app

Para publicar uma nova versão depois de mudar os arquivos:

```powershell
firebase.cmd deploy --only "database,hosting" --account manopain22@gmail.com
```

## Arquivos

| Arquivo | O que é |
|---|---|
| `index.html` | Página do jogo |
| `app.js` | Lógica: salas, regras, vez de cada um, cartas na mão, shots |
| `store.js` | Sincronização: Firebase Realtime Database, ou modo local de teste |
| `styles.css` | Visual mobile-first |
| `firebase-config.js` | **Onde você cola a configuração do seu Firebase** |
| `database.rules.json` / `firebase.json` | Regras do banco e deploy pelo Firebase Hosting |

Não tem build, npm nem framework: são só arquivos estáticos.

## Como funciona

- **Host** cria a sala, define a **quantidade de cartas** (13, 26, 52, 104, qualquer número ou **ilimitado**) e a **regra de cada carta** antes de começar.
- Cada regra tem:
  - nome e explicação;
  - tipo: *só mostrar a regra* ou *quem tirou distribui N shots*. A pessoa escolhe no celular quem bebe, e o escolhido recebe um aviso na tela;
  - **"Fica na mão de quem tirou"**: a carta vai para a mão da pessoa e só tem efeito quando ela **usar/descartar** (ex.: 6 = ida ao banheiro). Se a carta for de distribuir shots, a distribuição acontece no momento do uso.
  - **"Carta regra"**: quem tira escreve uma regra. Ela aparece como **regra ativa** no topo da tela de todos e acaba sozinha quando chega de novo a vez de quem criou. Também dá para configurar quantas voltas ela dura. O host, ou quem criou a regra, pode encerrá-la antes no ✕. Vem marcada no 8.
- **Selfie como avatar** (opcional): dá para tirar na tela inicial, antes de entrar, ou depois, tocando no próprio avatar ou em ☰ › "Meu avatar". A foto é reduzida para 192×192 e fica guardada só enquanto a sala existir. Ela é apagada quando:
  - o jogador sai da sala ou é removido;
  - o host toca em **Fechar sala** (apaga a sala e todas as fotos);
  - o último jogador sai;
  - a sala fica 12 horas sem nenhuma jogada. A limpeza roda quando alguém abre o jogo.
- Cada um tira a carta na sua vez, e todos veem a carta e a regra ao mesmo tempo.
- O host pode **pular a vez**, **remover jogadores**, **passar o comando** e **encerrar a brincadeira** quando quiser, pelo menu ☰.
- No fim aparece o placar de quem mais bebeu, quem mais mandou e quem tirou mais cartas. "Nova rodada" volta para a sala mantendo jogadores e regras.

## Testar no computador (sem Firebase)

Com `firebase-config.js` vazio, o jogo roda em **modo local**: cada aba do navegador vira um jogador.
É preciso servir os arquivos por HTTP (abrir o `index.html` direto não funciona por causa dos módulos JS):

```powershell
npx serve .
```

Depois abra o endereço mostrado em 2 ou mais abas.

## Colocar no ar (para jogar entre celulares)

### 1. Criar o banco no Firebase (grátis)
1. Acesse https://console.firebase.google.com e crie um projeto. O Google Analytics não é necessário.
2. No menu, abra **Build > Realtime Database > Criar banco de dados**, escolha a região (ex.: `us-central1`) e comece em **modo bloqueado**.
3. Na aba **Regras**, cole o conteúdo de `database.rules.json` e publique.
4. Em **Configurações do projeto (⚙️) > Seus apps**, clique em **</> (Web)**, registre o app e copie o objeto `firebaseConfig`.
5. Cole-o em `firebase-config.js`, no lugar de `null`. Confira se tem o campo `databaseURL`.

### 2a. Hospedar na Vercel
1. Suba a pasta para um repositório no GitHub.
2. Em https://vercel.com, clique em **Add New > Project**, importe o repositório e use Framework **Other**, sem build.
3. Deploy. O link gerado (ex.: `sueca.vercel.app`) é o que vocês abrem no celular.

> A Vercel só serve os arquivos. Quem faz o tempo real é o Firebase Realtime Database, porque a Vercel não mantém conexões WebSocket.

### 2b. Ou hospedar no próprio Firebase
```powershell
npm install -g firebase-tools
```
```powershell
firebase login
```
```powershell
firebase init hosting
```
Quando perguntar a pasta pública, responda `.`; quando perguntar se é SPA, responda **não**. Depois:
```powershell
firebase deploy
```

## Limites desta versão (protótipo)

- As regras do banco são abertas: quem souber o código de uma sala consegue escrever nela. Para uso entre amigos é suficiente; para algo público, o próximo passo é adicionar o login anônimo do Firebase e regras por jogador.
- Salas antigas ficam no banco. Dá para limpar manualmente no console ou criar uma limpeza automática depois.
- O app avisa quem deve beber, mas não verifica se a pessoa bebeu 😄
