FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run build

FROM nginx:1.28-alpine
# When the container starts, the image fills in ${API_UPSTREAM} and, because of the second
# variable, ${NGINX_LOCAL_RESOLVERS} from /etc/resolv.conf.
ENV API_UPSTREAM=http://server:3000 NGINX_ENTRYPOINT_LOCAL_RESOLVERS=1
COPY nginx.conf.template /etc/nginx/templates/default.conf.template
COPY --from=build /app/dist /usr/share/nginx/html
