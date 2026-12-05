# Regra Obrigatória de Deploy (dist/ Pré-Compilado)

- **SEMPRE compilar localmente antes de qualquer deploy (`npm run build`)** e enviar as pastas `apps/agent/dist` e `apps/web/dist` atualizadas no commit para o repositório.
- **NUNCA** adicionar `dist` ou `dist/` ao `.gitignore` ou `.dockerignore`.
- **NUNCA** rodar `npm run build` ou `npm ci --include=dev` dentro do `Dockerfile` da VPS: o container deve usar `NODE_ENV=production`, instalar apenas dependências de produção (`npm ci --omit=dev`) e executar diretamente o `dist/` pré-compilado.
- Motivo: evita OOM Kill / travamento da VPS compartilhada (Coolify) e reduz o tempo de deploy de ~10 minutos para segundos.
