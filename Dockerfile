# Builds the site, then serves the finished files with nginx.
FROM node:24-alpine AS build
WORKDIR /app
COPY field/package.json field/package-lock.json ./
RUN npm ci
COPY field/ ./
RUN npm run build

# Runs as the non-root user "nginx" and listens on 8080.
FROM nginxinc/nginx-unprivileged:1.30-alpine
COPY field/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 8080
