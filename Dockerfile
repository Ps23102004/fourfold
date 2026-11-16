FROM node:22-alpine
# openssl lets the server make a self-signed certificate, so friends on the same network can use the microphone over https;
# if the line fails the game still runs (plain http, voice on this computer only)
RUN apk add --no-cache openssl || true
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY server.js ./
COPY public ./public
EXPOSE 3000 3443
CMD ["node", "server.js"]
