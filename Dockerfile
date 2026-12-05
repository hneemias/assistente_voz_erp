FROM node:22-bookworm-slim

WORKDIR /app

# Instala curl, certificados e fuso horário de Brasília (sem compiladores pesados)
RUN apt-get update && apt-get install -y --no-install-recommends \
    curl \
    ca-certificates \
    tzdata \
    && rm -rf /var/lib/apt/lists/*

ENV TZ=America/Sao_Paulo
RUN ln -snf /usr/share/zoneinfo/$TZ /etc/localtime && echo $TZ > /etc/timezone

# Ambiente de produção: instala apenas dependências de runtime e usa dist/ pré-compilado localmente
ENV NODE_ENV=production
ENV PORT=3001

# Copia manifests para aproveitar cache das camadas
COPY package.json package-lock.json ./
COPY apps/agent/package.json ./apps/agent/
COPY apps/web/package.json ./apps/web/

# Instala apenas dependências de produção
RUN npm ci --omit=dev

# Copia os artefatos pré-compilados (apps/agent/dist e apps/web/dist) e arquivos necessários
COPY apps ./apps
COPY scripts ./scripts

# Expõe a porta HTTP configurada
EXPOSE 3001

# Healthcheck interno do container
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD curl -f http://localhost:3001/healthz || exit 1

# Inicia o servidor unificado (Express + Frontend estático + LiveKit Worker)
CMD ["node", "apps/agent/dist/start-production.js"]
