# CLIPBENCH PRODUCTION IMAGE — `npm start` (server.mjs) with ffmpeg and yt-dlp for link transcription.
# Runs on any host that can run a container; DEPLOY.md covers Oracle Cloud (deploy/oracle/compose.yml).
#
# PUBLIC_* settings are compiled into the browser code at build time, so they're build arguments; they're public
# values. Server secrets (database URL, API keys) are NOT build arguments — the host provides them at runtime, and
# .env is never copied into the image (.dockerignore).

# ---- build ----
FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
# npm ci's postinstall copies the ffmpeg core (with its license) into public/ and builds the drawtext font.
COPY scripts ./scripts
COPY public ./public
COPY licenses ./licenses
# onnxruntime-node (a dependency of kokoro-js) would download a CUDA build on x86 Linux; the server never runs it.
ENV npm_config_onnxruntime_node_install_cuda=skip
RUN npm ci
COPY . .
ARG PUBLIC_SUPABASE_URL
ARG PUBLIC_SUPABASE_PUBLISHABLE_KEY
ARG PUBLIC_TURNSTILE_SITE_KEY
ARG PUBLIC_CONTACT_EMAIL
ARG PUBLIC_CONTACT_PHONE
ARG PUBLIC_OPERATOR_NAME
ARG PUBLIC_OPERATOR_ADDRESS
ARG PUBLIC_SUPPORT_HOURS
ARG PUBLIC_GRIEVANCE_OFFICER
ARG PUBLIC_ALLOW_NONCOMMERCIAL_MODELS
ENV PUBLIC_SUPABASE_URL=$PUBLIC_SUPABASE_URL \
    PUBLIC_SUPABASE_PUBLISHABLE_KEY=$PUBLIC_SUPABASE_PUBLISHABLE_KEY \
    PUBLIC_TURNSTILE_SITE_KEY=$PUBLIC_TURNSTILE_SITE_KEY \
    PUBLIC_CONTACT_EMAIL=$PUBLIC_CONTACT_EMAIL \
    PUBLIC_CONTACT_PHONE="$PUBLIC_CONTACT_PHONE" \
    PUBLIC_OPERATOR_NAME="$PUBLIC_OPERATOR_NAME" \
    PUBLIC_OPERATOR_ADDRESS="$PUBLIC_OPERATOR_ADDRESS" \
    PUBLIC_SUPPORT_HOURS="$PUBLIC_SUPPORT_HOURS" \
    PUBLIC_GRIEVANCE_OFFICER="$PUBLIC_GRIEVANCE_OFFICER" \
    PUBLIC_ALLOW_NONCOMMERCIAL_MODELS=$PUBLIC_ALLOW_NONCOMMERCIAL_MODELS
# After the build, the browser-only AI runtimes (ONNX, Transformers.js, Kokoro, ffmpeg.wasm, MediaPipe) live in dist/client
# as static files; the server never imports them (~1 GB), so they're dropped from the runtime image.
RUN npm run build && npm prune --omit=dev \
 && rm -rf node_modules/kokoro-js node_modules/onnxruntime-node node_modules/onnxruntime-web \
           node_modules/@huggingface node_modules/@ffmpeg node_modules/@mediapipe

# ---- run ----
FROM node:22-bookworm-slim
ARG TARGETARCH
# ffmpeg: audio extraction for link transcription. yt-dlp: the official standalone build (no Python needed), latest
# release at build time — sites change often, so redeploying picks up yt-dlp's fixes.
RUN apt-get update \
 && apt-get install -y --no-install-recommends ffmpeg ca-certificates curl \
 && rm -rf /var/lib/apt/lists/* \
 && curl -fsSL -o /usr/local/bin/yt-dlp "https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp_linux$( [ "$TARGETARCH" = "arm64" ] && echo _aarch64 )" \
 && chmod +x /usr/local/bin/yt-dlp \
 && yt-dlp --version
WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0 PORT=8080
# Owned by the unprivileged `node` user (files copied from some drives arrive owner-only).
COPY --from=build --chown=node:node /app/package.json /app/server.mjs ./
COPY --from=build --chown=node:node /app/dist ./dist
COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/supabase/prod-ca-2021.crt ./supabase/prod-ca-2021.crt
USER node
EXPOSE 8080
CMD ["node", "server.mjs"]
