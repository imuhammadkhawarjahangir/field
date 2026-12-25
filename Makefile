# NEXUS Makefile. `make deploy` is the production command: build, then start and wait
# until the site is healthy. There is no migrate target because there is no database.
DOCKER_COMPOSE ?= docker compose

.DEFAULT_GOAL := help
.PHONY: help build up deploy down restart ps logs shell

help:    ## list these commands
	@awk -F ':.*## ' '/^[a-z]+:.*## / { printf "  make %-8s %s\n", $$1, $$2 }' Makefile

build:   ## build the image
	$(DOCKER_COMPOSE) build

up:      ## build and start the site
	$(DOCKER_COMPOSE) build
	$(DOCKER_COMPOSE) up -d --remove-orphans

deploy:  ## production deploy: build, start, wait until the site is healthy
	$(DOCKER_COMPOSE) build
	$(DOCKER_COMPOSE) up -d --wait --wait-timeout 180 --remove-orphans

down:    ## stop the site and remove its container
	$(DOCKER_COMPOSE) down

restart: ## restart the site
	$(DOCKER_COMPOSE) restart

ps:      ## show the container and whether it is healthy
	$(DOCKER_COMPOSE) ps

logs:    ## follow the logs
	$(DOCKER_COMPOSE) logs -f

shell:   ## open a shell in the container
	$(DOCKER_COMPOSE) exec web sh
