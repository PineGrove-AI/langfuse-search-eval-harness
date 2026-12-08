FROM node:26-alpine
RUN npm install --global pnpm@12.10.1
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile
COPY tsconfig.json ./
COPY src ./src
# No questions in the image: they are mounted at /app/datasets (docker-compose.yaml).
RUN mkdir datasets
USER node
ENTRYPOINT ["node_modules/.bin/tsx", "src/cli.ts"]
