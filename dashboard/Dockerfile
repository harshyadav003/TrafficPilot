
FROM node:24-alpine

WORKDIR /app

RUN npm install dotenv@17

WORKDIR /app/dashboard

COPY package.json package-lock.json ./

RUN npm ci

COPY . .

RUN chown -R node:node /app/dashboard

ENV DASHBOARD_HOST=0.0.0.0

USER node

EXPOSE 5173

CMD ["npm", "run", "dev"]
