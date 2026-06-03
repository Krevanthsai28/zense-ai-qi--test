.PHONY: install dev kill install-tesseract zap-start zap-stop zap-restart zap-status

install:
	@bash install.sh

install-tesseract:
	@bash install.sh --tesseract-only

dev:
	@bash dev.sh

kill: zap-stop
	@bash kill.sh

# ── OWASP ZAP container management ───────────────────────────────────────────
# Auto-detects podman or docker. ZAP API runs on http://localhost:8080.

_RUNTIME := $(shell command -v podman 2>/dev/null || command -v docker 2>/dev/null)

zap-start:
	@if [ -z "$(_RUNTIME)" ]; then \
	  echo "ERROR: Neither podman nor docker found. Install Podman Desktop: https://podman-desktop.io"; exit 1; \
	fi
	@echo "Using runtime: $(_RUNTIME)"
	@if $(_RUNTIME) ps --filter name=zap-daemon --format '{{.Names}}' 2>/dev/null | grep -q zap-daemon; then \
	  echo "ZAP daemon is already running on http://localhost:8080"; \
	else \
	  $(_RUNTIME) rm -f zap-daemon 2>/dev/null || true; \
	  $(_RUNTIME) run -d --name zap-daemon -p 8080:8080 \
	    ghcr.io/zaproxy/zaproxy:stable \
	    zap.sh -daemon -host 0.0.0.0 -port 8080 \
	    -config api.disablekey=true \
	    -config 'api.addrs.addr(0).name=.*' \
	    -config 'api.addrs.addr(0).enabled=true'; \
	  echo "ZAP daemon started → http://localhost:8080"; \
	fi

zap-stop:
	@if [ -z "$(_RUNTIME)" ]; then echo "No container runtime found."; exit 1; fi
	@$(_RUNTIME) rm -f zap-daemon 2>/dev/null && echo "ZAP daemon stopped." || echo "ZAP daemon was not running."

zap-restart: zap-stop zap-start

zap-status:
	@if [ -z "$(_RUNTIME)" ]; then echo "No container runtime found."; exit 1; fi
	@if $(_RUNTIME) ps --filter name=zap-daemon --format '{{.Names}}' 2>/dev/null | grep -q zap-daemon; then \
	  echo "ZAP daemon: RUNNING on http://localhost:8080"; \
	else \
	  echo "ZAP daemon: STOPPED"; \
	fi