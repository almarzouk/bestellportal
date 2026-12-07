.PHONY: install dev-api dev-web test lint e2e build seed

install:
	cd api && npm ci
	cd frontend && npm ci

dev-api:
	cd api && npm run dev

dev-web:
	cd frontend && npm run dev

seed:
	cd api && npm run db:seed

lint:
	cd api && npm run lint && npm run typecheck && npm run format:check
	cd frontend && npx eslint src e2e --max-warnings=0 && npm run typecheck

test: lint
	cd api && npm test

e2e:
	cd frontend && npx playwright test

build:
	cd api && npm run build
	cd frontend && npm run build
