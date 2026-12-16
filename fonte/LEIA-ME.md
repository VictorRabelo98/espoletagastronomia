# Fonte

A raiz do repositório guarda o **resultado** do build — é o que o GitHub
Pages serve. Esta pasta guarda a **origem**: os 24 módulos separados, o CSS
sem as costuras do build, o catálogo com os caminhos originais das fotos, e
os dois scripts que transformam um no outro.

Ela está versionada por um motivo concreto: em 15/12/2026 o ambiente de
trabalho foi substituído e levou junto a única cópia do projeto-fonte. O
repositório tinha só o bundle. Deu para reconstruir, mas foi uma tarde de
trabalho que não precisava existir.

## Os dois builds

```bash
python3 fonte/build.py --veu --nova    # arquivo único, para mandar prévia
python3 fonte/build-site.py            # pasta publicável -> fonte/site/
```

O `build.py` embute tudo num HTML só, que abre com duplo clique. Serve para
mandar por WhatsApp, não para hospedar.

O `build-site.py` gera a pasta que vai para a raiz do repositório: arquivos
separados, imagens como arquivo, e o carimbo de conteúdo no endereço de cada
um — é o carimbo que faz uma correção chegar na hora em vez de esperar o
cache do navegador expirar.

## Publicar

```bash
python3 fonte/build-site.py
cp -r fonte/site/. .
git add -A && git commit && git push
```

## desempacotar.py

Reconstrói os módulos a partir do bundle publicado, desfazendo o que o
`empacotar()` do build.py faz. Foi escrito para a recuperação de 16/12/2026
e fica aqui como rede: enquanto o repositório tiver o bundle, o fonte é
recuperável.
