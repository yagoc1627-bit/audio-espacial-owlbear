# Áudio Espacial — protótipo Owlbear Rodeo

Extensão não publicada: cada fonte acompanha um token de personagem e o volume cai linearmente com a distância em pixels da cena. Interface em pt-BR, pensada para popover estreito/touch no Android. A página `background.html` declarada por `background_url` mantém os players fora do popover; o painel e o fundo trocam configuração/estado por `OBR.broadcast` no canal `com.yago.audio-espacial/background-v1`, com destino `LOCAL`.

## Requisitos e execução

- Node.js 20+ e npm 10+.
- `npm install`
- `npm test`
- `npm run build`
- Para desenvolvimento: `npm run dev`.
- O `manifest.json` aponta para `./index.html` e `./background.html`; para carregar no Owlbear, hospede o conteúdo de `dist/` em HTTPS e informe o endereço HTTPS do manifesto. Isso é apenas uma instrução para uso local/privado; o projeto não foi publicado.

## Como usar

1. Mestre abre a extensão dentro de uma cena. A lista de âncoras é formada pelos itens da camada `CHARACTER`; cada fonte salva o ID do token escolhido como marcador.
2. Busque na **biblioteca local** por nome ou categoria, selecione um som e toque **Pré-escuta** (a amostra toca uma vez). Escolha token, raio em pixels e volume máximo (0–100%), então adicione. O catálogo é lido diretamente de `public/sounds/catalogo.json`; novos itens válidos aparecem sem alteração do código. Opcionalmente, abra **Usar um URL HTTPS próprio** para informar um endereço público que entregue áudio diretamente.
3. Efeitos curtos repetem em loop ao serem usados como fontes. Cada jogador baixa/toca a própria cópia no dispositivo.
4. Jogador escolhe explicitamente o token observador e toca **Solicitar ativação**. A UI envia a cena/token/fontes ao iframe de fundo pelo broadcast `LOCAL`; é o próprio contexto de fundo que chama `play()`.
5. Fechar o popover não deve parar o player da página de fundo. **Parar áudio** interrompe localmente. Troca/fim de cena, token observador removido e alteração das fontes param o áudio por segurança.

## Autoplay: limite importante e teste real

O gesto no popover **não é tratado como gesto do iframe invisível** e não há garantia de que autorize o `play()` no contexto de fundo. A permissão `autoplay` do manifesto e o uso de `background_url` não anulam políticas do navegador, da WebView/Owlbear ou do sistema. O fundo tenta iniciar e devolve os resultados por `LOCAL`; `NotAllowedError` aparece como **bloqueado**, falhas por fonte aparecem ao lado da fonte. Se o browser aceitar `play()`, a UI informa isso, mas tal resolução não comprova que o áudio esteja audível.

### Roteiro manual (Owlbear real + dispositivo/navegador alvo)

1. Hospede o build em HTTPS privado e carregue a extensão de teste no Owlbear; use uma fonte HTTPS direta de áudio conhecida e dois tokens de personagem na cena.
2. Abra o popover, escolha o observador e toque **Solicitar ativação**. Registre se o status vira “navegador aceitou play()” ou “Autoplay bloqueado”; ouça e confira se a posição/raio correspondem.
3. Com áudio aceito, feche o popover e mova os tokens. O áudio deve continuar e o volume deve acompanhar as posições, pois o fundo mantém sua própria inscrição às mudanças dos itens da cena.
4. Reabra o popover, confirme o estado, toque **Parar áudio**, depois solicite novamente. Repita após recarregar a cena/extensão e em uma sessão limpa: políticas podem variar entre navegadores, versões, WebViews e preferências do usuário.
5. Repita com URL inacessível ou formato/codec não suportado e confirme que a falha é exibida sem ser apresentada como autoplay bem-sucedido.

Se autoplay for bloqueado, não há contorno automático confiável no código: um clique no popover não pode ser declarado como autorização no iframe de fundo. Este protótipo reporta a falha em vez de fingir sucesso; pode ser necessário investigar a política específica do Owlbear/WebView ou rever a arquitetura para aquele ambiente. Não foi feita validação real em Owlbear/Android neste trabalho.

## Compartilhamento e limitações importantes

- Configurações ficam em metadata da cena e são compartilhadas com quem participa. URLs, nomes, token IDs, raio e volume **não são segredos**; não grave credenciais nem links privados. Os URLs da biblioteca apontam para os arquivos da extensão; endereços externos HTTPS de localhost, domínios `.local` e faixas IPv4 privadas comuns são recusados, mas nomes DNS externos ainda precisam ser conferidos pelo mestre. O mestre é o único que pode editar/remover pela interface, mas isso não torna a metadata privada.
- Cada jogador precisa abrir esta extensão, escolher seu observador e solicitar ativação no próprio dispositivo. Não há reprodução sincronizada: latência, posição observada, carregamento e falhas são locais a cada dispositivo.
- Use URLs HTTPS diretos, acessíveis publicamente, não links de compartilhamento de páginas/players nem uploads do Owlbear. A extensão não valida antecipadamente se o servidor realmente entrega áudio; formatos, codecs, CORS/rede, hotlink e políticas do host podem impedir playback.
- Distância euclidiana entre posições `item.position` (pixels). Atenuação linear: `volumeMax × max(0, 1 − distância/raio)`; na borda e além fica em silêncio. Não representa distância acústica/calibração física.
- Token âncora apagado: fonte permanece listada pelo mestre, é marcada como sem token e fica muda até ser removida ou reconfigurada. Token observador apagado: playback para e seleção volta a pedir escolha. Troca/ausência de cena para os players.
- Página de fundo acompanha tokens e metadata mesmo quando o popover fecha. Fechar a própria extensão, descarregar a página de fundo ou suspender o processo do navegador pode interromper o áudio; nenhum player web garante reprodução em background sob suspensão do sistema.

## Implementação e segurança

O SDK é usado via `@owlbear-rodeo/sdk` e Vite. O mestre grava somente o namespace `com.yago.audio-espacial/sources`. Metadata e mensagens recebidas são tratadas como não confiáveis: esquema/limites são validados, até 100 fontes, URLs apenas HTTPS sem credenciais e com bloqueio de localhost/faixas IPv4 privadas identificáveis; conteúdo textual é escapado e renderizado como texto. A interface não injeta HTML vindo de nomes/URLs. Catálogo e áudio local usam `new URL(..., import.meta.env.BASE_URL)` para preservar o subdiretório em hospedagem relativa, incluindo GitHub Pages. O popover não encerra players ao perder foco; a página de fundo cuida do áudio e acompanha a cena. Subscriptions de metadata, cena e itens são religadas em mudança de cena e removidas no fim de vida do background.

## Testes

`npm test` executa testes Node automatizados das fórmulas, elegibilidade de token, validação de URLs públicas, leitura do esquema real do catálogo, resolução de URLs para subdiretórios e sanitização/escapamento. `npm run build` verifica o bundle Vite. Build/testes não simulam Owlbear real, comunicação entre iframes sob runtime Owlbear, hosts externos, reprodução audível nem Android real: para isso, siga o roteiro manual acima.
