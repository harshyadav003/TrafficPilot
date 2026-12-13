FROM node:24-alpine AS builder

WORKDIR /app

RUN npm install dotenv@17

WORKDIR /app/dashboard

COPY package.json package-lock.json ./

RUN npm ci

COPY . .

RUN npm run build

FROM nginx:alpine

COPY --from=builder /app/dashboard/dist /usr/share/nginx/html

COPY nginx.conf.template /etc/nginx/templates/default.conf.template

ENV NGINX_ENVSUBST_FILTER="^(API_KEY|ADMIN_API_KEY)$"

EXPOSE 80

CMD ["nginx", "-g", "daemon off;"]