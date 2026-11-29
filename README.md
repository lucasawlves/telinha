# TELINHA

Compartilhar tela com os amigos, no estilo Persona 5 em 8 bits.

- **Site:** abre direto no navegador (GitHub Pages).
- **Programa para Windows:** baixe o `Telinha-Instalador.exe` em **Releases**. Ele transmite o som só do programa escolhido (sem pegar o Discord) e se atualiza sozinho.

## Como atualizar (para o dono do repositório)

- **Mudou só a tela** (botões, chat, transições, qualidade): troque o `index.html`. Quem tem o programa já vê a mudança na próxima vez que abrir.
- **Mudou o programa** (som, janela): aumente a versão em `programa/package.json` e em `versao.json` (ex.: `1.1.0` → `1.2.0`) e crie a tag `v1.2.0`. O GitHub Actions monta o `Telinha-Instalador.exe` sozinho e publica em Releases, e o programa mostra "NOVA VERSÃO" para todo mundo.

A pasta `programa/` guarda o código do programa (Electron + captura de som do Windows).
