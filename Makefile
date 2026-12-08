.PHONY: install build run test dependencies

BUN ?= bun
MODEL ?=
LOCAL_BACKEND_DIR ?= $(CURDIR)/.letta/phase3-local-backend

install:
	$(BUN) install --frozen-lockfile

build:
	$(BUN) run build

run: build
	@test -n "$(MODEL)" || (echo "Usage: make run MODEL=<model-handle>"; exit 2)
	LETTA_LOCAL_BACKEND_DIR="$(LOCAL_BACKEND_DIR)" node letta.js --backend local --new-agent --toolset default --permission-mode standard --model "$(MODEL)"

test:
	$(BUN) run check
	$(BUN) test src/permissions/explanation.test.ts src/permissions/permissions-cli.test.ts src/permissions/format-denial.test.ts

dependencies:
	@node -e 'const p = require("./package.json"); for (const [group, deps] of Object.entries({ dependencies: p.dependencies, devDependencies: p.devDependencies })) for (const [name, version] of Object.entries(deps ?? {})) console.log(group + " " + name + "@" + version);'
