FROM node:22-bookworm-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --include=dev
COPY . .
RUN npm run build && npm prune --omit=dev
ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV PORT=8790
EXPOSE 8790
CMD ["npm", "start"]
